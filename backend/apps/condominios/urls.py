import hashlib
import hmac
import logging
import secrets
from decimal import Decimal
from html import escape

from django.contrib.auth.password_validation import validate_password
from django.core.cache import cache
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.db.models import DecimalField, F, IntegerField, OuterRef, ProtectedError, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.http import HttpResponse
from django.urls import path
from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.generics import get_object_or_404
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.routers import DefaultRouter
from rest_framework.views import APIView

from apps.core.audit import registrar_auditoria
from apps.core.models import HistorialNotificacion
from apps.core.money import ServicioError, q2
from apps.core.notificaciones import _portal_url, _wrap_html, enviar_correo, enviar_correo_condominio
from apps.finanzas.models import AvisoCobro
from apps.finanzas.services import _ids_grupo_y_descendientes, calcular_deuda_inmueble
from apps.suscripciones.models import PlanSuscripcion, SuscripcionCondominio
from apps.suscripciones.services import asegurar_planes_default, verificar_cupo_inmuebles
from apps.usuarios.models import MiembroCondominio, Rol, SolicitudAccesoResidente, Usuario
from apps.usuarios.permissions import IsCondominioMember

from .importador import ImportacionError, importar_inmuebles
from .models import (
    Condominio,
    CuentaBancariaCondominio,
    GrupoInmueble,
    HistorialTitularidad,
    Inmueble,
    Moneda,
    generar_codigo_invitacion,
)
from .plantilla import XLSX_CONTENT_TYPE, generar_plantilla_inmuebles_xlsx

logger = logging.getLogger(__name__)

MAX_BYTES = 5 * 1024 * 1024
ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA]
WRITE_ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR]


class IsAdminCondominio(IsCondominioMember):
    roles = WRITE_ADMIN_ROLES
    message = "Solo administradores pueden gestionar inmuebles."


class IsAdminOrJunta(IsCondominioMember):
    roles = ADMIN_ROLES
    message = "Solo administradores o Junta pueden consultar esta información."


class GrupoInmuebleSerializer(serializers.ModelSerializer):
    ruta_completa = serializers.CharField(read_only=True)
    cantidad_inmuebles = serializers.SerializerMethodField()

    class Meta:
        model = GrupoInmueble
        fields = ["id", "nombre", "tipo", "padre", "orden", "ruta_completa", "cantidad_inmuebles"]

    def get_cantidad_inmuebles(self, obj) -> int:
        if hasattr(obj, "num_inmuebles"):
            return int(obj.num_inmuebles or 0)
        return obj.inmuebles.count()


class GrupoInmuebleWriteSerializer(serializers.Serializer):
    nombre = serializers.CharField(max_length=80)
    tipo = serializers.ChoiceField(choices=GrupoInmueble.Tipo.choices, default=GrupoInmueble.Tipo.TORRE)
    padre = serializers.UUIDField(required=False, allow_null=True)
    orden = serializers.IntegerField(min_value=0, max_value=9999, required=False, default=0)


class GrupoInmuebleViewSet(viewsets.ViewSet):
    permission_classes = [IsCondominioMember]

    def list(self, request):
        count_sq = (
            Inmueble.objects.filter(grupo_id=OuterRef("pk"))
            .values("grupo_id")
            .annotate(c=Sum(Value(1)))
            .values("c")[:1]
        )
        qs = (
            GrupoInmueble.objects.filter(condominio=request.condominio)
            .select_related("padre")
            .annotate(num_inmuebles=Coalesce(Subquery(count_sq, output_field=IntegerField()), Value(0)))
            .order_by("orden", "nombre")
        )
        return Response(GrupoInmuebleSerializer(qs, many=True).data)

    def create(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            return Response({"detail": "Solo administradores pueden crear categorías."}, status=403)
        data = request.data.copy()
        if data.get("padre") == "":
            data["padre"] = None
        ser = GrupoInmuebleWriteSerializer(data=data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data
        padre = None
        if v.get("padre"):
            padre = get_object_or_404(GrupoInmueble.objects.filter(condominio=request.condominio), pk=v["padre"])
        try:
            with transaction.atomic():
                grupo = GrupoInmueble.objects.create(
                    condominio=request.condominio,
                    nombre=v["nombre"].strip(),
                    tipo=v["tipo"],
                    padre=padre,
                    orden=v["orden"],
                )
        except IntegrityError:
            return Response({"detail": "Ya existe una categoría con ese nombre en el mismo nivel."}, status=400)
        return Response(GrupoInmuebleSerializer(grupo).data, status=status.HTTP_201_CREATED)

    def partial_update(self, request, pk=None):
        if request.rol not in WRITE_ADMIN_ROLES:
            return Response({"detail": "Solo administradores pueden editar categorías."}, status=403)
        grupo = get_object_or_404(GrupoInmueble.objects.filter(condominio=request.condominio), pk=pk)
        data = request.data.copy()
        if data.get("padre") == "":
            data["padre"] = None
        ser = GrupoInmuebleWriteSerializer(data=data, partial=True)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data
        if "padre" in v:
            nuevo_padre_id = v["padre"]
            if nuevo_padre_id:
                if nuevo_padre_id in _ids_grupo_y_descendientes(request.condominio.id, grupo.id):
                    return Response({"detail": "No se puede asignar un subgrupo como padre (ciclo)."}, status=400)
                grupo.padre = get_object_or_404(
                    GrupoInmueble.objects.filter(condominio=request.condominio), pk=nuevo_padre_id
                )
            else:
                grupo.padre = None
        if "nombre" in v:
            grupo.nombre = v["nombre"].strip()
        if "tipo" in v:
            grupo.tipo = v["tipo"]
        if "orden" in v:
            grupo.orden = v["orden"]
        try:
            with transaction.atomic():
                grupo.save()
        except IntegrityError:
            return Response({"detail": "Ya existe una categoría con ese nombre en el mismo nivel."}, status=400)
        return Response(GrupoInmuebleSerializer(grupo).data)


class InmuebleSerializer(serializers.ModelSerializer):
    propietario_email = serializers.SerializerMethodField()
    propietario_nombre = serializers.SerializerMethodField()
    propietario_telefono = serializers.SerializerMethodField()
    inquilino_email = serializers.SerializerMethodField()
    grupo_nombre = serializers.SerializerMethodField()
    deuda_base = serializers.SerializerMethodField()
    es_moroso = serializers.SerializerMethodField()

    class Meta:
        model = Inmueble
        fields = [
            "id",
            "torre_o_zona",
            "identificador",
            "tipo_unidad",
            "estado_ocupacion",
            "grupo",
            "grupo_nombre",
            "piso_o_nivel",
            "alicuota",
            "saldo_a_favor_base",
            "deuda_inicial_base",
            "moroso_manual",
            "propietario_email",
            "propietario_nombre",
            "propietario_telefono",
            "inquilino_email",
            "deuda_base",
            "es_moroso",
        ]

    def get_propietario_email(self, obj) -> str:
        return obj.propietario.email if obj.propietario_id else ""

    def get_propietario_nombre(self, obj) -> str:
        return obj.propietario.nombre_completo if obj.propietario_id else ""

    def get_propietario_telefono(self, obj) -> str:
        return obj.propietario.telefono if obj.propietario_id else ""

    def get_inquilino_email(self, obj) -> str | None:
        return obj.inquilino.email if obj.inquilino_id else None

    def get_grupo_nombre(self, obj) -> str | None:
        return obj.grupo.ruta_completa if obj.grupo_id else None

    def _calc_deuda(self, obj) -> Decimal:
        if hasattr(obj, "deuda_avisos_calc"):
            deuda_avisos = obj.deuda_avisos_calc or Decimal("0")
        else:
            avisos = obj.avisos.filter(estado__in=[AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL])
            deuda_avisos = sum((a.monto_total_base - a.monto_pagado_base for a in avisos), Decimal("0"))
        return q2(deuda_avisos + (obj.deuda_inicial_base or Decimal("0")))

    def get_deuda_base(self, obj) -> str:
        return f"{self._calc_deuda(obj):.2f}"

    def get_es_moroso(self, obj) -> bool:
        return self._calc_deuda(obj) > Decimal("0")


class InmuebleCreateSerializer(serializers.Serializer):
    torre_o_zona = serializers.CharField(max_length=50, required=False, allow_blank=True, default="")
    identificador = serializers.CharField(max_length=50)
    tipo_unidad = serializers.ChoiceField(
        choices=Inmueble.TipoUnidad.choices, required=False, default=Inmueble.TipoUnidad.APARTAMENTO
    )
    estado_ocupacion = serializers.ChoiceField(
        choices=Inmueble.EstadoOcupacion.choices, required=False, default=Inmueble.EstadoOcupacion.OCUPADO
    )
    grupo = serializers.UUIDField(required=False, allow_null=True)
    piso_o_nivel = serializers.CharField(max_length=30, required=False, allow_blank=True, default="")
    alicuota = serializers.DecimalField(
        max_digits=8, decimal_places=5, min_value=Decimal("0.00001"), max_value=Decimal("100")
    )
    propietario_email = serializers.EmailField(required=False, allow_blank=True, default="")
    propietario_nombre = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    saldo_a_favor_base = serializers.DecimalField(
        max_digits=12, decimal_places=2, required=False, default=Decimal("0.00"), min_value=Decimal("0.00")
    )
    deuda_inicial_base = serializers.DecimalField(
        max_digits=12, decimal_places=2, required=False, default=Decimal("0.00"), min_value=Decimal("0.00")
    )
    moroso_manual = serializers.BooleanField(required=False, default=False)

    def validate(self, attrs):
        estado = attrs.get("estado_ocupacion", Inmueble.EstadoOcupacion.OCUPADO)
        email = (attrs.get("propietario_email") or "").strip()
        if not self.partial and estado != Inmueble.EstadoOcupacion.SIN_INQUILINO and not email:
            raise serializers.ValidationError(
                {"propietario_email": "Ingresa el correo del propietario o marca el inmueble como 'Sin inquilino'."}
            )
        return attrs


def _asegurar_acceso_residente(condominio: Condominio, usuario: Usuario, rol: str = Rol.PROPIETARIO) -> MiembroCondominio:
    """Crea o reactiva la membresía de un residente en el condominio."""
    membresia, created = MiembroCondominio.objects.get_or_create(
        usuario=usuario,
        condominio=condominio,
        defaults={"rol": rol, "activo": True},
    )
    if not created and not membresia.activo:
        membresia.activo = True
        membresia.save(update_fields=["activo", "actualizado_en"])
    return membresia


def _revocar_acceso_si_sin_unidades(condominio: Condominio, usuario: Usuario | None, actor: Usuario) -> bool:
    """Desactiva MiembroCondominio de un residente saliente si ya no tiene unidades en este condominio
    y no posee rol administrativo/junta. Preserva el historial contable intacto.
    """
    if usuario is None:
        return False
    tiene_otra_unidad = (
        Inmueble.objects.filter(condominio=condominio)
        .filter(Q(propietario=usuario) | Q(inquilino=usuario))
        .exists()
    )
    if tiene_otra_unidad:
        return False

    membresia = MiembroCondominio.objects.filter(
        usuario=usuario, condominio=condominio, activo=True
    ).first()
    if membresia is None or membresia.rol in ADMIN_ROLES:
        return False

    membresia.activo = False
    membresia.save(update_fields=["activo", "actualizado_en"])
    SolicitudAccesoResidente.objects.filter(
        condominio=condominio,
        usuario=usuario,
        estado=SolicitudAccesoResidente.Estado.PENDIENTE,
    ).update(
        estado=SolicitudAccesoResidente.Estado.RECHAZADA,
        motivo_rechazo="Desvinculado por cambio de ocupación/propietario del inmueble.",
        revisado_por=actor,
        revisado_en=timezone.now(),
    )
    registrar_auditoria(
        usuario=actor,
        instancia=membresia,
        accion="revocar_acceso_residente",
        antes={"activo": True, "usuario": usuario.email},
        despues={"activo": False, "usuario": usuario.email},
        condominio_id=condominio.id,
    )
    return True


def _notificar_nuevo_propietario(condominio: Condominio, inmueble: Inmueble, usuario: Usuario) -> None:
    if not usuario.email:
        return
    try:
        portal_base = _portal_url().rstrip("/")
        origin = portal_base[: -len("/portal")] if portal_base.endswith("/portal") else portal_base
        if not usuario.has_usable_password() and condominio.codigo_invitacion:
            enlace = f"{origin}/unirse?codigo={condominio.codigo_invitacion}"
            instruccion = (
                "Para crear tu contraseña y activar tu acceso al Portal Residente, ingresa en el siguiente enlace "
                f"y selecciona tu unidad ({inmueble}):\n{enlace}"
            )
            btn_label = "Activar mi cuenta de residente"
        else:
            enlace = f"{origin}/login"
            instruccion = f"Ya puedes ingresar con tu cuenta al Portal Residente para consultar tu unidad ({inmueble}):\n{enlace}"
            btn_label = "Ir al Portal Residente"

        nombre = usuario.nombre_completo or usuario.email
        asunto = f"[{condominio.nombre}] Acceso habilitado para {inmueble}"
        texto = f"Hola {nombre},\n\nLa administración de {condominio.nombre} te asignó la unidad {inmueble}.\n\n{instruccion}\n"
        html = _wrap_html(
            condominio.nombre,
            f"Bienvenido a {condominio.nombre}",
            f"<p>Hola <strong>{escape(nombre)}</strong>,</p>"
            f"<p>La administración te ha asignado la unidad <strong>{escape(str(inmueble))}</strong>.</p>"
            f"<p style='margin-top:16px;'><a href='{escape(enlace)}' style='display:inline-block;"
            "background:#065f46;color:#ffffff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:bold;'>"
            f"{btn_label}</a></p>",
        )
        enviar_correo_condominio(condominio, [usuario.email], asunto, texto, html)
    except Exception:
        logger.exception("No se pudo enviar correo de bienvenida al nuevo propietario %s", usuario.email)


class InmuebleViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = InmuebleSerializer
    permission_classes = [IsCondominioMember]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Inmueble.objects.none()
        deuda_sq = (
            AvisoCobro.objects.filter(
                inmueble_id=OuterRef("pk"),
                estado__in=[AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL],
            )
            .values("inmueble_id")
            .annotate(s=Sum(F("monto_total_base") - F("monto_pagado_base")))
            .values("s")[:1]
        )
        qs = (
            Inmueble.objects.filter(condominio=self.request.condominio)
            .select_related("propietario", "inquilino", "grupo__padre")
            .annotate(
                deuda_avisos_calc=Coalesce(
                    Subquery(deuda_sq, output_field=DecimalField(max_digits=14, decimal_places=2)),
                    Value(Decimal("0.00")),
                    output_field=DecimalField(max_digits=14, decimal_places=2),
                )
            )
            .order_by("torre_o_zona", "identificador")
        )
        if self.request.rol not in ADMIN_ROLES:
            qs = qs.filter(Q(propietario=self.request.user) | Q(inquilino=self.request.user))
        q = (self.request.query_params.get("q") or "").strip()
        if q:
            qs = qs.filter(
                Q(identificador__icontains=q)
                | Q(torre_o_zona__icontains=q)
                | Q(piso_o_nivel__icontains=q)
                | Q(grupo__nombre__icontains=q)
                | Q(propietario__nombre_completo__icontains=q)
                | Q(propietario__email__icontains=q)
            )
        grupo_id = (self.request.query_params.get("grupo") or "").strip()
        if grupo_id:
            grupo = GrupoInmueble.objects.filter(condominio=self.request.condominio, pk=grupo_id).first()
            if grupo:
                ids = _ids_grupo_y_descendientes(self.request.condominio.id, grupo.id)
                qs = qs.filter(grupo_id__in=ids)
            else:
                qs = qs.none()
        tipo_unidad = (self.request.query_params.get("tipo_unidad") or "").strip()
        if tipo_unidad:
            qs = qs.filter(tipo_unidad=tipo_unidad)
        return qs

    def create(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            return Response({"detail": "Solo administradores pueden crear inmuebles."}, status=status.HTTP_403_FORBIDDEN)
        try:
            verificar_cupo_inmuebles(request.condominio, nuevos=1)
        except ServicioError as e:
            return Response({"detail": str(e)}, status=status.HTTP_402_PAYMENT_REQUIRED)
        raw = request.data.copy()
        if raw.get("grupo") == "":
            raw["grupo"] = None
        ser = InmuebleCreateSerializer(data=raw)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        email = (data.get("propietario_email") or "").strip().lower()
        nombre = (data.get("propietario_nombre") or "").strip()
        grupo = None
        if data.get("grupo"):
            grupo = get_object_or_404(GrupoInmueble.objects.filter(condominio=request.condominio), pk=data["grupo"])
        torre = data["torre_o_zona"].strip() or (grupo.nombre if grupo else "")
        try:
            with transaction.atomic():
                prop = None
                if email:
                    prop, created = Usuario.objects.get_or_create(
                        email=email, defaults={"nombre_completo": nombre or email}
                    )
                    if created:
                        prop.set_unusable_password()
                        prop.save(update_fields=["password"])
                    _asegurar_acceso_residente(request.condominio, prop, Rol.PROPIETARIO)
                inmueble = Inmueble.objects.create(
                    condominio=request.condominio,
                    torre_o_zona=torre,
                    identificador=data["identificador"].strip(),
                    tipo_unidad=data["tipo_unidad"],
                    estado_ocupacion=data["estado_ocupacion"],
                    grupo=grupo,
                    piso_o_nivel=data["piso_o_nivel"].strip(),
                    alicuota=data["alicuota"],
                    propietario=prop,
                    saldo_a_favor_base=data["saldo_a_favor_base"],
                    deuda_inicial_base=data["deuda_inicial_base"],
                    moroso_manual=data["deuda_inicial_base"] > Decimal("0"),
                )
        except IntegrityError:
            return Response(
                {"detail": "Ya existe un inmueble con esa torre/zona e identificador en este condominio."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(InmuebleSerializer(inmueble).data, status=status.HTTP_201_CREATED)

    def partial_update(self, request, pk=None):
        if request.rol not in WRITE_ADMIN_ROLES:
            return Response({"detail": "Solo administradores pueden editar inmuebles."}, status=status.HTTP_403_FORBIDDEN)
        inmueble = get_object_or_404(Inmueble.objects.filter(condominio=request.condominio), pk=pk)
        raw = request.data.copy()
        if raw.get("grupo") == "":
            raw["grupo"] = None
        ser = InmuebleCreateSerializer(data=raw, partial=True)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data

        antes = {
            "estado_ocupacion": inmueble.estado_ocupacion,
            "propietario": inmueble.propietario.email if inmueble.propietario_id else "",
            "alicuota": str(inmueble.alicuota),
            "deuda_inicial_base": str(inmueble.deuda_inicial_base),
            "moroso_manual": inmueble.moroso_manual,
        }
        old_propietario = inmueble.propietario
        old_inquilino = inmueble.inquilino
        nuevo_propietario_asignado = None

        with transaction.atomic():
            if "estado_ocupacion" in data:
                inmueble.estado_ocupacion = data["estado_ocupacion"]
                if data["estado_ocupacion"] == Inmueble.EstadoOcupacion.SIN_INQUILINO:
                    inmueble.inquilino = None
                    if not (data.get("propietario_email") or "").strip():
                        inmueble.propietario = None
                elif data["estado_ocupacion"] == Inmueble.EstadoOcupacion.OCUPADO:
                    inmueble.inquilino = None
            if "propietario_email" in data:
                email = (data["propietario_email"] or "").strip().lower()
                nombre = (data.get("propietario_nombre") or "").strip()
                if email:
                    prop, created = Usuario.objects.get_or_create(
                        email=email, defaults={"nombre_completo": nombre or email}
                    )
                    if created:
                        prop.set_unusable_password()
                        prop.save(update_fields=["password"])
                    elif nombre and not prop.nombre_completo:
                        prop.nombre_completo = nombre
                        prop.save(update_fields=["nombre_completo"])
                    _asegurar_acceso_residente(request.condominio, prop, Rol.PROPIETARIO)
                    if not old_propietario or old_propietario.id != prop.id:
                        nuevo_propietario_asignado = prop
                    inmueble.propietario = prop
                elif inmueble.estado_ocupacion == Inmueble.EstadoOcupacion.SIN_INQUILINO:
                    inmueble.propietario = None
            if "grupo" in data:
                inmueble.grupo = (
                    get_object_or_404(GrupoInmueble.objects.filter(condominio=request.condominio), pk=data["grupo"])
                    if data["grupo"]
                    else None
                )
            if "alicuota" in data:
                otras_alicuotas = (
                    Inmueble.objects.filter(condominio=request.condominio)
                    .exclude(pk=inmueble.pk)
                    .aggregate(s=Sum("alicuota"))["s"]
                    or Decimal("0")
                )
                nueva_suma = otras_alicuotas + Decimal(data["alicuota"])
                if nueva_suma > Decimal("100.001"):
                    return Response(
                        {
                            "detail": (
                                f"La suma total de alícuotas quedaría en {nueva_suma:.5f}% y no puede superar 100%."
                            )
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

            for field in (
                "torre_o_zona",
                "identificador",
                "tipo_unidad",
                "piso_o_nivel",
                "alicuota",
                "saldo_a_favor_base",
                "deuda_inicial_base",
            ):
                if field in data:
                    val = data[field].strip() if isinstance(data[field], str) else data[field]
                    setattr(inmueble, field, val)
            if "deuda_inicial_base" in data:
                inmueble.moroso_manual = (inmueble.deuda_inicial_base or Decimal("0")) > Decimal("0")
            try:
                with transaction.atomic():
                    inmueble.save()
            except IntegrityError:
                return Response(
                    {"detail": "Ya existe otro inmueble con esa torre/zona e identificador en este condominio."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            # Registrar Historial de Titularidad con saldo de corte si cambió el propietario
            if (old_propietario.id if old_propietario else None) != (
                inmueble.propietario.id if inmueble.propietario_id else None
            ):
                HistorialTitularidad.objects.create(
                    condominio=request.condominio,
                    inmueble=inmueble,
                    tipo_rol=HistorialTitularidad.TipoRol.PROPIETARIO,
                    usuario_anterior=old_propietario,
                    usuario_nuevo=inmueble.propietario,
                    deuda_corte_base=calcular_deuda_inmueble(inmueble),
                    saldo_a_favor_corte_base=q2(inmueble.saldo_a_favor_base or Decimal("0.00")),
                    motivo=(request.data.get("motivo_cambio_titular") or "Actualización de titularidad").strip()[:255],
                    registrado_por=request.user,
                )

            # Revocar acceso de residentes salientes si ya no poseen otras unidades en este condominio
            usuarios_actuales = {inmueble.propietario_id, inmueble.inquilino_id}
            for saliente in (old_propietario, old_inquilino):
                if saliente is not None and saliente.id not in usuarios_actuales:
                    _revocar_acceso_si_sin_unidades(request.condominio, saliente, request.user)

            registrar_auditoria(
                request.user,
                inmueble,
                "editar_inmueble",
                antes,
                {
                    "estado_ocupacion": inmueble.estado_ocupacion,
                    "propietario": inmueble.propietario.email if inmueble.propietario_id else "",
                    "alicuota": str(inmueble.alicuota),
                    "deuda_inicial_base": str(inmueble.deuda_inicial_base),
                    "moroso_manual": inmueble.moroso_manual,
                },
                condominio_id=request.condominio.id,
            )

        if nuevo_propietario_asignado is not None:
            _notificar_nuevo_propietario(request.condominio, inmueble, nuevo_propietario_asignado)

        return Response(InmuebleSerializer(inmueble).data, status=status.HTTP_200_OK)

    def destroy(self, request, pk=None):
        if request.rol not in WRITE_ADMIN_ROLES:
            return Response(
                {"detail": "Solo administradores pueden eliminar inmuebles."},
                status=status.HTTP_403_FORBIDDEN,
            )
        inmueble = get_object_or_404(Inmueble.objects.filter(condominio=request.condominio), pk=pk)
        if inmueble.avisos.exists() or inmueble.pagos.exists():
            return Response(
                {
                    "detail": (
                        "No se puede eliminar este inmueble porque ya tiene avisos de cobro o pagos "
                        "en el historial contable. Puedes editarlo y marcarlo como 'Sin inquilino'."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        label = str(inmueble)
        antes = {"identificador": inmueble.identificador, "torre_o_zona": inmueble.torre_o_zona, "alicuota": str(inmueble.alicuota)}
        try:
            with transaction.atomic():
                SolicitudAccesoResidente.objects.filter(inmueble=inmueble).delete()
                HistorialNotificacion.objects.filter(inmueble=inmueble).update(inmueble=None)
                registrar_auditoria(
                    request.user,
                    inmueble,
                    "eliminar_inmueble",
                    antes,
                    None,
                    condominio_id=request.condominio.id,
                )
                inmueble.delete()
        except ProtectedError:
            return Response(
                {"detail": "Este inmueble tiene registros asociados y no puede eliminarse físicamente."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response({"detail": f"Inmueble '{label}' eliminado correctamente."}, status=status.HTTP_200_OK)


class ImportarInmueblesView(APIView):
    """POST multipart con el campo `archivo` (.xlsx). Todo o nada."""

    permission_classes = [IsAdminCondominio]
    parser_classes = [MultiPartParser]

    def post(self, request):
        archivo = request.FILES.get("archivo")
        if archivo is None:
            return Response({"errores": ["Falta el campo 'archivo'."]}, status=400)
        if archivo.size > MAX_BYTES:
            return Response({"errores": ["El archivo supera 5 MB."]}, status=400)
        try:
            n = importar_inmuebles(request.condominio, archivo, request.user)
        except ImportacionError as e:
            return Response({"errores": e.errores}, status=400)
        return Response({"creados": n}, status=201)


class PlantillaInmueblesView(APIView):
    """GET que descarga la plantilla corporativa .xlsx lista para importar inmuebles."""

    permission_classes = [IsAdminCondominio]

    def get(self, request):
        contenido = generar_plantilla_inmuebles_xlsx(request.condominio)
        resp = HttpResponse(contenido, content_type=XLSX_CONTENT_TYPE)
        resp["Content-Disposition"] = 'attachment; filename="plantilla-inmuebles.xlsx"'
        return resp


class CuentaBancariaSerializer(serializers.ModelSerializer):
    class Meta:
        model = CuentaBancariaCondominio
        fields = [
            "id",
            "banco_o_plataforma",
            "tipo",
            "titular",
            "titular_documento",
            "numero_o_dato",
            "nota_interna",
            "activa",
            "creado_en",
        ]


class CuentaBancariaListCreateView(APIView):
    permission_classes = [IsCondominioMember]

    def get(self, request):
        qs = CuentaBancariaCondominio.objects.filter(condominio=request.condominio)
        if request.rol not in ADMIN_ROLES:
            qs = qs.filter(activa=True)
        return Response(CuentaBancariaSerializer(qs, many=True).data)

    def post(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            return Response({"detail": "Solo administradores pueden registrar cuentas receptoras."}, status=403)
        ser = CuentaBancariaSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        cuenta = CuentaBancariaCondominio.objects.create(condominio=request.condominio, **ser.validated_data)
        return Response(CuentaBancariaSerializer(cuenta).data, status=status.HTTP_201_CREATED)


class DesactivarCuentaBancariaView(APIView):
    permission_classes = [IsAdminCondominio]

    def post(self, request, pk):
        cuenta = get_object_or_404(CuentaBancariaCondominio.objects.filter(condominio=request.condominio), pk=pk)
        cuenta.activa = False
        cuenta.save(update_fields=["activa", "actualizado_en"])
        return Response(CuentaBancariaSerializer(cuenta).data)


class CondominioWriteSerializer(serializers.Serializer):
    nombre = serializers.CharField(max_length=150)
    tipo_propiedad = serializers.ChoiceField(
        choices=Condominio.TipoPropiedad.choices,
        default=Condominio.TipoPropiedad.CONDOMINIO,
    )
    rif = serializers.CharField(max_length=20)
    direccion = serializers.CharField(required=False, allow_blank=True, default="")
    moneda_base = serializers.ChoiceField(choices=Moneda.choices, default=Moneda.USD)
    porcentaje_fondo_reserva = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        min_value=Decimal("0.00"),
        max_value=Decimal("100.00"),
        required=False,
        default=Decimal("0.00"),
    )
    dia_vencimiento = serializers.IntegerField(min_value=1, max_value=28, required=False, default=5)
    plan_codigo = serializers.CharField(max_length=30, required=False, allow_blank=True, default="")

    def validate_nombre(self, value: str) -> str:
        clean = value.strip()
        if len(clean) < 2:
            raise serializers.ValidationError("Ingresa un nombre válido para el condominio.")
        return clean

    def validate_rif(self, value: str) -> str:
        clean = value.strip().upper()
        if len(clean) < 4:
            raise serializers.ValidationError("Ingresa un RIF o identificador fiscal válido.")
        return clean


class CondominioViewSet(viewsets.ViewSet):
    permission_classes = [IsAuthenticated]

    def list(self, request):
        from apps.usuarios.urls import CondominioResumenSerializer

        qs = (
            Condominio.objects.filter(
                activo=True,
                miembros__usuario=request.user,
                miembros__activo=True,
            )
            .distinct()
            .order_by("nombre")
        )
        return Response(CondominioResumenSerializer(qs, many=True).data)

    def retrieve(self, request, pk=None):
        from apps.usuarios.urls import CondominioResumenSerializer

        miembro = (
            MiembroCondominio.objects.select_related("condominio")
            .filter(usuario=request.user, condominio_id=pk, activo=True, condominio__activo=True)
            .first()
        )
        if miembro is None:
            return Response({"detail": "No tienes acceso a este condominio."}, status=status.HTTP_403_FORBIDDEN)
        return Response(CondominioResumenSerializer(miembro.condominio).data)

    def create(self, request):
        from apps.usuarios.urls import CondominioResumenSerializer, _serialize_me

        if not getattr(request.user, "email_verificado", False):
            return Response(
                {"detail": "Debes verificar tu correo electrónico antes de crear un nuevo condominio."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        membresias_activas = list(
            MiembroCondominio.objects.select_related("condominio").filter(
                usuario=request.user, activo=True, condominio__activo=True
            )
        )
        if membresias_activas and all(m.condominio.es_demo for m in membresias_activas):
            return Response(
                {"detail": "Estás en Modo Demo. Activa un plan real primero para crear tu condominio."},
                status=status.HTTP_403_FORBIDDEN,
            )

        ser = CondominioWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        if Condominio.objects.filter(rif__iexact=v["rif"]).exists():
            return Response(
                {"detail": "Ya existe un condominio registrado con este RIF."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            asegurar_planes_default()
            plan_codigo = (v.get("plan_codigo") or "").strip()
            plan = (
                PlanSuscripcion.objects.filter(codigo=plan_codigo, activo=True).first()
                if plan_codigo
                else None
            ) or PlanSuscripcion.objects.get(codigo="residencial")

            condo = Condominio.objects.create(
                nombre=v["nombre"],
                tipo_propiedad=v["tipo_propiedad"],
                rif=v["rif"],
                direccion=v.get("direccion", "").strip(),
                moneda_base=v["moneda_base"],
                porcentaje_fondo_reserva=v.get("porcentaje_fondo_reserva", Decimal("0.00")),
                dia_vencimiento=v.get("dia_vencimiento", 5),
                activo=True,
                es_demo=False,
            )
            MiembroCondominio.objects.create(
                usuario=request.user,
                condominio=condo,
                rol=Rol.ADMINISTRADOR,
                activo=True,
            )
            SuscripcionCondominio.objects.create(
                condominio=condo,
                plan=plan,
                estado=SuscripcionCondominio.Estado.ACTIVA,
            )
            registrar_auditoria(
                request.user,
                condo,
                "crear_condominio",
                None,
                {"nombre": condo.nombre, "rif": condo.rif, "tipo_propiedad": condo.tipo_propiedad, "plan": plan.codigo},
                condominio_id=condo.id,
            )

        return Response(
            {
                "condominio": CondominioResumenSerializer(condo).data,
                "usuario": _serialize_me(request.user),
            },
            status=status.HTTP_201_CREATED,
        )

    def partial_update(self, request, pk=None):
        from apps.usuarios.urls import CondominioResumenSerializer, _serialize_me

        miembro = (
            MiembroCondominio.objects.select_related("condominio")
            .filter(
                usuario=request.user,
                condominio_id=pk,
                activo=True,
                condominio__activo=True,
                rol__in=WRITE_ADMIN_ROLES,
            )
            .first()
        )
        if miembro is None:
            return Response(
                {"detail": "Solo administradores de este condominio pueden editarlo."},
                status=status.HTTP_403_FORBIDDEN,
            )

        condo = miembro.condominio
        ser = CondominioWriteSerializer(data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        if "rif" in v and Condominio.objects.filter(rif__iexact=v["rif"]).exclude(pk=condo.pk).exists():
            return Response(
                {"detail": "Ya existe otro condominio registrado con este RIF."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        antes = {
            "nombre": condo.nombre,
            "tipo_propiedad": condo.tipo_propiedad,
            "rif": condo.rif,
            "direccion": condo.direccion,
            "moneda_base": condo.moneda_base,
            "porcentaje_fondo_reserva": str(condo.porcentaje_fondo_reserva),
        }
        for field in (
            "nombre",
            "tipo_propiedad",
            "rif",
            "direccion",
            "moneda_base",
            "porcentaje_fondo_reserva",
            "dia_vencimiento",
        ):
            if field in v:
                val = v[field].strip() if isinstance(v[field], str) else v[field]
                setattr(condo, field, val)
        condo.save()
        registrar_auditoria(
            request.user,
            condo,
            "editar_condominio",
            antes,
            {
                "nombre": condo.nombre,
                "tipo_propiedad": condo.tipo_propiedad,
                "rif": condo.rif,
                "direccion": condo.direccion,
                "moneda_base": condo.moneda_base,
                "porcentaje_fondo_reserva": str(condo.porcentaje_fondo_reserva),
            },
            condominio_id=condo.id,
        )
        return Response(
            {
                "condominio": CondominioResumenSerializer(condo).data,
                "usuario": _serialize_me(request.user),
            }
        )


class IsAdminReadCondominio(IsCondominioMember):
    roles = ADMIN_ROLES
    message = "Solo administradores o junta pueden consultar solicitudes de residentes."


class RegenerarCodigoInvitacionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        from apps.usuarios.urls import CondominioResumenSerializer, _serialize_me

        miembro = (
            MiembroCondominio.objects.select_related("condominio")
            .filter(
                usuario=request.user,
                condominio_id=pk,
                activo=True,
                condominio__activo=True,
                rol__in=WRITE_ADMIN_ROLES,
            )
            .first()
        )
        if miembro is None:
            return Response(
                {"detail": "Solo administradores de este condominio pueden gestionar el enlace de registro."},
                status=status.HTTP_403_FORBIDDEN,
            )

        condo = miembro.condominio
        regenerar = request.data.get("regenerar", True)
        if isinstance(regenerar, str):
            regenerar = regenerar.lower() not in ("false", "0", "no")
        antes = {
            "codigo_invitacion": condo.codigo_invitacion,
            "registro_residentes_activo": condo.registro_residentes_activo,
        }

        updated_fields = ["actualizado_en"]
        if "registro_residentes_activo" in request.data:
            condo.registro_residentes_activo = bool(request.data["registro_residentes_activo"])
            updated_fields.append("registro_residentes_activo")

        if regenerar:
            for _ in range(25):
                nuevo = generar_codigo_invitacion(condo.nombre)
                if nuevo != condo.codigo_invitacion and not Condominio.objects.filter(codigo_invitacion=nuevo).exists():
                    condo.codigo_invitacion = nuevo
                    updated_fields.append("codigo_invitacion")
                    break

        condo.save(update_fields=updated_fields)
        registrar_auditoria(
            request.user,
            condo,
            "actualizar_codigo_invitacion",
            antes,
            {
                "codigo_invitacion": condo.codigo_invitacion,
                "registro_residentes_activo": condo.registro_residentes_activo,
            },
            condominio_id=condo.id,
        )
        return Response(
            {
                "condominio": CondominioResumenSerializer(condo).data,
                "usuario": _serialize_me(request.user),
            }
        )


class SolicitudAccesoResidenteSerializer(serializers.ModelSerializer):
    usuario_email = serializers.EmailField(source="usuario.email", read_only=True)
    usuario_nombre = serializers.CharField(source="usuario.nombre_completo", read_only=True)
    usuario_telefono = serializers.CharField(source="usuario.telefono", read_only=True)
    inmueble_label = serializers.SerializerMethodField()
    propietario_actual_nombre = serializers.SerializerMethodField()
    propietario_actual_email = serializers.SerializerMethodField()
    inquilino_actual_email = serializers.SerializerMethodField()
    revisado_por_nombre = serializers.SerializerMethodField()

    class Meta:
        model = SolicitudAccesoResidente
        fields = [
            "id",
            "usuario",
            "usuario_email",
            "usuario_nombre",
            "usuario_telefono",
            "inmueble",
            "inmueble_label",
            "propietario_actual_nombre",
            "propietario_actual_email",
            "inquilino_actual_email",
            "rol_solicitado",
            "estado",
            "motivo_rechazo",
            "revisado_por_nombre",
            "revisado_en",
            "creado_en",
        ]

    def get_inmueble_label(self, obj) -> str:
        return str(obj.inmueble)

    def get_propietario_actual_nombre(self, obj) -> str:
        return obj.inmueble.propietario.nombre_completo if obj.inmueble.propietario_id else ""

    def get_propietario_actual_email(self, obj) -> str:
        return obj.inmueble.propietario.email if obj.inmueble.propietario_id else ""

    def get_inquilino_actual_email(self, obj) -> str:
        return obj.inmueble.inquilino.email if obj.inmueble.inquilino_id else ""

    def get_revisado_por_nombre(self, obj) -> str | None:
        return obj.revisado_por.nombre_completo if obj.revisado_por_id else None


class SolicitudAccesoListView(APIView):
    permission_classes = [IsAdminReadCondominio]

    def get(self, request):
        qs = (
            SolicitudAccesoResidente.objects.filter(condominio=request.condominio)
            .select_related("usuario", "inmueble__propietario", "inmueble__inquilino", "revisado_por")
            .order_by("-creado_en")
        )
        estado_q = (request.query_params.get("estado") or "").strip()
        if estado_q:
            qs = qs.filter(estado=estado_q)
        return Response(SolicitudAccesoResidenteSerializer(qs[:100], many=True).data)


class ResolverSolicitudAccesoView(APIView):
    permission_classes = [IsAdminCondominio]

    def post(self, request, pk):
        solicitud = get_object_or_404(
            SolicitudAccesoResidente.objects.select_related("usuario", "inmueble").filter(
                condominio=request.condominio
            ),
            pk=pk,
        )
        if solicitud.estado != SolicitudAccesoResidente.Estado.PENDIENTE:
            return Response(
                {"detail": "Esta solicitud ya fue procesada anteriormente."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        accion = str(request.data.get("accion") or "").strip().lower()
        if accion not in ("aprobar", "rechazar"):
            return Response(
                {"detail": "Acción inválida. Usa 'aprobar' o 'rechazar'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        condo = request.condominio
        inm = solicitud.inmueble
        usuario = solicitud.usuario
        motivo = str(request.data.get("motivo_rechazo") or "").strip()[:255]

        with transaction.atomic():
            solicitud.revisado_por = request.user
            solicitud.revisado_en = timezone.now()

            if accion == "aprobar":
                solicitud.estado = SolicitudAccesoResidente.Estado.APROBADA
                solicitud.motivo_rechazo = ""

                inm_fields = ["actualizado_en"]
                if solicitud.rol_solicitado == SolicitudAccesoResidente.RolSolicitado.PROPIETARIO:
                    inm.propietario = usuario
                    inm_fields.append("propietario")
                    if inm.estado_ocupacion == Inmueble.EstadoOcupacion.SIN_INQUILINO:
                        inm.estado_ocupacion = Inmueble.EstadoOcupacion.OCUPADO
                        inm_fields.append("estado_ocupacion")
                else:
                    inm.inquilino = usuario
                    inm_fields.append("inquilino")
                    if inm.estado_ocupacion == Inmueble.EstadoOcupacion.SIN_INQUILINO:
                        inm.estado_ocupacion = Inmueble.EstadoOcupacion.ALQUILADO
                        inm_fields.append("estado_ocupacion")
                inm.save(update_fields=inm_fields)

                membresia = MiembroCondominio.objects.filter(usuario=usuario, condominio=condo).first()
                if membresia is None:
                    MiembroCondominio.objects.create(
                        usuario=usuario,
                        condominio=condo,
                        rol=solicitud.rol_solicitado,
                        activo=True,
                    )
                else:
                    update_m = []
                    if not membresia.activo:
                        membresia.activo = True
                        update_m.append("activo")
                    if membresia.rol not in ADMIN_ROLES and membresia.rol != solicitud.rol_solicitado:
                        membresia.rol = solicitud.rol_solicitado
                        update_m.append("rol")
                    if update_m:
                        membresia.save(update_fields=update_m)
            else:
                solicitud.estado = SolicitudAccesoResidente.Estado.RECHAZADA
                solicitud.motivo_rechazo = motivo

            solicitud.save(update_fields=["estado", "motivo_rechazo", "revisado_por", "revisado_en", "actualizado_en"])
            registrar_auditoria(
                request.user,
                solicitud,
                f"solicitud_residente_{accion}",
                None,
                {"usuario": usuario.email, "inmueble": str(inm), "rol": solicitud.rol_solicitado},
                condominio_id=condo.id,
            )

        # Notificación por correo al vecino (no bloquea la transacción)
        try:
            portal = _portal_url()
            if accion == "aprobar":
                asunto = f"[{condo.nombre}] Acceso aprobado al Portal de Residentes"
                texto = (
                    f"Hola {usuario.nombre_completo or usuario.email},\n\n"
                    f"La administración de {condo.nombre} ha aprobado tu acceso para el inmueble {inm}.\n"
                    f"Ya puedes ingresar a tu portal con tu correo y contraseña en: {portal}\n"
                )
                cuerpo = (
                    f"<p>Hola <strong>{escape(usuario.nombre_completo or usuario.email)}</strong>,</p>"
                    f"<p>La administración de <strong>{escape(condo.nombre)}</strong> aprobó tu acceso para "
                    f"el inmueble <strong>{escape(str(inm))}</strong>.</p>"
                    "<p>Ya puedes consultar tus avisos de cobro, reportar pagos y descargar solvencias en tu portal.</p>"
                )
                enviar_correo_condominio(condo, [usuario.email], asunto, texto, _wrap_html("Acceso Aprobado", condo.nombre, cuerpo))
            else:
                asunto = f"[{condo.nombre}] Solicitud de acceso no aprobada"
                motivo_txt = motivo or "Contacta a la administración para validar los datos de tu inmueble."
                texto = (
                    f"Hola {usuario.nombre_completo or usuario.email},\n\n"
                    f"Tu solicitud de acceso para {inm} en {condo.nombre} no fue aprobada.\n"
                    f"Motivo: {motivo_txt}\n"
                )
                cuerpo = (
                    f"<p>Hola <strong>{escape(usuario.nombre_completo or usuario.email)}</strong>,</p>"
                    f"<p>Tu solicitud de acceso para <strong>{escape(str(inm))}</strong> no fue aprobada.</p>"
                    f"<p><strong>Motivo:</strong> {escape(motivo_txt)}</p>"
                )
                enviar_correo_condominio(condo, [usuario.email], asunto, texto, _wrap_html("Solicitud Revisada", condo.nombre, cuerpo))
        except Exception:
            logger.exception("Error notificando resolución de solicitud %s", solicitud.id)

        return Response(SolicitudAccesoResidenteSerializer(solicitud).data)


class CrearResidenteDirectoSerializer(serializers.Serializer):
    inmueble_id = serializers.UUIDField()
    nombre_completo = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    telefono = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    rol = serializers.ChoiceField(
        choices=SolicitudAccesoResidente.RolSolicitado.choices,
        default=SolicitudAccesoResidente.RolSolicitado.PROPIETARIO,
    )
    password = serializers.CharField(write_only=True, required=False, allow_blank=True, default="")

    def validate_email(self, value: str) -> str:
        return value.strip().lower()

    def validate_password(self, value: str) -> str:
        val = (value or "").strip()
        if val:
            if len(val) < 8:
                raise serializers.ValidationError("La contraseña debe tener al menos 8 caracteres.")
            try:
                validate_password(val)
            except DjangoValidationError as exc:
                raise serializers.ValidationError(list(exc.messages))
        return val


class CrearResidenteDirectoView(APIView):
    permission_classes = [IsAdminCondominio]

    def post(self, request):
        ser = CrearResidenteDirectoSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        condo = request.condominio
        inm = get_object_or_404(Inmueble.objects.filter(condominio=condo), pk=v["inmueble_id"])
        email = v["email"]
        raw_password = v.get("password") or ""
        generada = False
        if not raw_password:
            raw_password = f"Cg{secrets.token_hex(4).upper()}!"
            generada = True

        usuario_nuevo_o_activado = False
        with transaction.atomic():
            usuario = Usuario.objects.filter(email__iexact=email).first()
            if usuario is None:
                usuario = Usuario.objects.create_user(
                    email=email,
                    password=raw_password,
                    nombre_completo=v["nombre_completo"].strip(),
                    telefono=v.get("telefono", "").strip(),
                    email_verificado=True,
                )
                usuario_nuevo_o_activado = True
            else:
                # B1: Nunca sobrescribir credenciales/perfil de cuentas existentes activas o de otros condominios
                pertenece_otro_condo = MiembroCondominio.objects.filter(usuario=usuario).exclude(condominio=condo).exists()
                if not usuario.has_usable_password() and not pertenece_otro_condo:
                    usuario.nombre_completo = v["nombre_completo"].strip() or usuario.nombre_completo
                    if v.get("telefono", "").strip() and not usuario.telefono:
                        usuario.telefono = v["telefono"].strip()
                    usuario.set_password(raw_password)
                    usuario.email_verificado = True
                    usuario.save()
                    usuario_nuevo_o_activado = True

            inm_fields = ["actualizado_en"]
            if v["rol"] == SolicitudAccesoResidente.RolSolicitado.PROPIETARIO:
                inm.propietario = usuario
                inm_fields.append("propietario")
                if inm.estado_ocupacion == Inmueble.EstadoOcupacion.SIN_INQUILINO:
                    inm.estado_ocupacion = Inmueble.EstadoOcupacion.OCUPADO
                    inm_fields.append("estado_ocupacion")
            else:
                inm.inquilino = usuario
                inm_fields.append("inquilino")
                if inm.estado_ocupacion == Inmueble.EstadoOcupacion.SIN_INQUILINO:
                    inm.estado_ocupacion = Inmueble.EstadoOcupacion.ALQUILADO
                    inm_fields.append("estado_ocupacion")
            inm.save(update_fields=inm_fields)

            membresia = MiembroCondominio.objects.filter(usuario=usuario, condominio=condo).first()
            if membresia is None:
                MiembroCondominio.objects.create(
                    usuario=usuario, condominio=condo, rol=v["rol"], activo=True
                )
            else:
                update_m = []
                if not membresia.activo:
                    membresia.activo = True
                    update_m.append("activo")
                if membresia.rol not in ADMIN_ROLES and membresia.rol != v["rol"]:
                    membresia.rol = v["rol"]
                    update_m.append("rol")
                if update_m:
                    membresia.save(update_fields=update_m)

            registrar_auditoria(
                request.user,
                inm,
                "crear_residente_directo",
                None,
                {"email": usuario.email, "inmueble": str(inm), "rol": v["rol"]},
                condominio_id=condo.id,
            )

        try:
            portal = _portal_url()
            asunto = f"[{condo.nombre}] Bienvenido al Portal de Residentes"
            if usuario_nuevo_o_activado:
                texto = (
                    f"Hola {usuario.nombre_completo},\n\n"
                    f"La administración de {condo.nombre} creó tu cuenta de residente para el inmueble {inm}.\n"
                    f"- Correo: {usuario.email}\n"
                    f"- Contraseña temporal: {raw_password}\n\n"
                    f"Ingresa al portal en: {portal}\n"
                )
                cuerpo = (
                    f"<p>Hola <strong>{escape(usuario.nombre_completo)}</strong>,</p>"
                    f"<p>Se activó tu cuenta de residente en <strong>{escape(condo.nombre)}</strong> "
                    f"para el inmueble <strong>{escape(str(inm))}</strong>.</p>"
                    f"<p><strong>Correo:</strong> {escape(usuario.email)}<br/>"
                    f"<strong>Contraseña temporal:</strong> <code>{escape(raw_password)}</code></p>"
                )
            else:
                texto = (
                    f"Hola {usuario.nombre_completo or usuario.email},\n\n"
                    f"La administración de {condo.nombre} vinculó el inmueble {inm} a tu cuenta existente en CondoGest.\n"
                    f"Ingresa con tu contraseña habitual en: {portal}\n"
                )
                cuerpo = (
                    f"<p>Hola <strong>{escape(usuario.nombre_completo or usuario.email)}</strong>,</p>"
                    f"<p>Se vinculó el inmueble <strong>{escape(str(inm))}</strong> en "
                    f"<strong>{escape(condo.nombre)}</strong> a tu cuenta existente de CondoGest.</p>"
                    "<p>Puedes ingresar usando tu contraseña habitual.</p>"
                )
            enviar_correo_condominio(condo, [usuario.email], asunto, texto, _wrap_html("Bienvenido al Portal", condo.nombre, cuerpo))
        except Exception:
            logger.exception("Error enviando bienvenida a residente directo %s", usuario.email)

        return Response(
            {
                "detail": (
                    f"Residente {usuario.nombre_completo} vinculado correctamente a {inm}."
                    if usuario_nuevo_o_activado
                    else f"Cuenta existente ({usuario.email}) vinculada a {inm} sin modificar su contraseña actual."
                ),
                "usuario_id": str(usuario.id),
                "email": usuario.email,
                "nombre_completo": usuario.nombre_completo,
                "rol": v["rol"],
                "inmueble_label": str(inm),
                "password_temporal": raw_password if (generada and usuario_nuevo_o_activado) else None,
            },
            status=status.HTTP_201_CREATED,
        )


def _delete_condo_otp_key(user_id, condo_id) -> str:
    return f"del_condo_otp:{user_id}:{condo_id}"


def _delete_condo_cd_key(user_id, condo_id) -> str:
    return f"del_condo_cd:{user_id}:{condo_id}"


def _hash_otp_code(code: str) -> str:
    return hashlib.sha256(code.encode("utf-8")).hexdigest()


class SolicitarEliminacionCondominioView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        miembro = (
            MiembroCondominio.objects.select_related("condominio")
            .filter(
                usuario=request.user,
                condominio_id=pk,
                activo=True,
                condominio__activo=True,
                rol__in=WRITE_ADMIN_ROLES,
            )
            .first()
        )
        if miembro is None:
            return Response(
                {"detail": "Solo administradores de este condominio pueden solicitar su eliminación."},
                status=status.HTTP_403_FORBIDDEN,
            )

        condo = miembro.condominio
        cd_key = _delete_condo_cd_key(request.user.id, condo.id)
        if cache.get(cd_key):
            return Response(
                {"detail": "Debes esperar unos segundos antes de solicitar otro código."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        codigo = f"{secrets.randbelow(1_000_000):06d}"
        cache.set(
            _delete_condo_otp_key(request.user.id, condo.id),
            {"hash": _hash_otp_code(codigo), "intentos": 0},
            timeout=600,
        )
        cache.set(cd_key, "1", timeout=60)

        asunto = f"[Seguridad CondoGest] Código para eliminar {condo.nombre}"
        texto = (
            f"Hola {request.user.nombre_completo or request.user.email},\n\n"
            f"Solicitaste eliminar el condominio '{condo.nombre}' (RIF: {condo.rif}).\n"
            f"Tu código de seguridad de 6 dígitos es: {codigo}\n\n"
            "Este código vence en 10 minutos. Si no solicitaste esta acción, ignora este correo.\n"
        )
        cuerpo = (
            f"<p>Hola <strong>{escape(request.user.nombre_completo or request.user.email)}</strong>,</p>"
            f"<p>Solicitaste eliminar el condominio <strong>{escape(condo.nombre)}</strong> "
            f"(RIF: {escape(condo.rif)}).</p>"
            "<p>Ingresa el siguiente código de seguridad de 6 dígitos para confirmar:</p>"
            "<div style='margin:16px 0;padding:16px;text-align:center;background:#fef2f2;"
            "border-radius:12px;font-size:28px;font-weight:800;letter-spacing:8px;color:#b91c1c;'>"
            f"{codigo}</div>"
            "<p style='font-size:12px;color:#64748b;'>El código vence en 10 minutos. "
            "Si no realizaste esta solicitud, ignora este correo.</p>"
        )
        try:
            enviar_correo(
                [request.user.email],
                asunto,
                texto,
                _wrap_html("Confirmación de Eliminación", condo.nombre, cuerpo),
            )
        except Exception:
            logger.exception("Error enviando OTP de eliminación para condominio %s", condo.id)
            return Response(
                {"detail": "No se pudo enviar el código de seguridad por correo en este momento. Intenta más tarde."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        return Response(
            {
                "detail": f"Enviamos un código de seguridad de 6 dígitos a {request.user.email}.",
                "cooldown_seconds": 60,
            }
        )


class EliminarCondominioView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        from apps.usuarios.urls import _serialize_me

        miembro = (
            MiembroCondominio.objects.select_related("condominio")
            .filter(
                usuario=request.user,
                condominio_id=pk,
                activo=True,
                condominio__activo=True,
                rol__in=WRITE_ADMIN_ROLES,
            )
            .first()
        )
        if miembro is None:
            return Response(
                {"detail": "Solo administradores de este condominio pueden eliminarlo."},
                status=status.HTTP_403_FORBIDDEN,
            )

        condo = miembro.condominio
        codigo = str(request.data.get("codigo") or "").strip()
        if not codigo or len(codigo) != 6 or not codigo.isdigit():
            return Response(
                {"detail": "Ingresa el código de seguridad de 6 dígitos enviado a tu correo."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        otp_key = _delete_condo_otp_key(request.user.id, condo.id)
        stored = cache.get(otp_key)
        if not stored:
            return Response(
                {"detail": "El código ha expirado o no fue solicitado. Solicita uno nuevo."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not hmac.compare_digest(stored["hash"], _hash_otp_code(codigo)):
            intentos = int(stored.get("intentos", 0)) + 1
            if intentos >= 5:
                cache.delete(otp_key)
                return Response(
                    {"detail": "Demasiados intentos fallidos. Solicita un nuevo código."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            stored["intentos"] = intentos
            cache.set(otp_key, stored, timeout=600)
            return Response({"detail": "Código de seguridad incorrecto."}, status=status.HTTP_400_BAD_REQUEST)

        nombre = condo.nombre
        rif_original = condo.rif
        with transaction.atomic():
            condo.activo = False
            condo.registro_residentes_activo = False
            condo.rif = f"{rif_original[:11]}#D{secrets.token_hex(3)}"
            condo.save(update_fields=["activo", "registro_residentes_activo", "rif", "actualizado_en"])
            MiembroCondominio.objects.filter(condominio=condo).update(activo=False)
            registrar_auditoria(
                request.user,
                condo,
                "eliminar_condominio",
                {"nombre": nombre, "rif": rif_original, "activo": True},
                {"activo": False},
                condominio_id=condo.id,
            )

        cache.delete(otp_key)
        cache.delete(_delete_condo_cd_key(request.user.id, condo.id))

        return Response(
            {
                "detail": f"Condominio '{nombre}' eliminado correctamente.",
                "usuario": _serialize_me(request.user),
            },
            status=status.HTTP_200_OK,
        )


router = DefaultRouter()
router.register("condominios", CondominioViewSet, basename="condominio")
router.register("inmuebles", InmuebleViewSet, basename="inmueble")
router.register("grupos-inmuebles", GrupoInmuebleViewSet, basename="grupo-inmueble")
class HistorialTitularidadListView(APIView):
    permission_classes = [IsAdminOrJunta]

    def get(self, request, pk):
        inmueble = get_object_or_404(Inmueble.objects.filter(condominio=request.condominio), pk=pk)
        items = (
            HistorialTitularidad.objects.filter(condominio=request.condominio, inmueble=inmueble)
            .select_related("usuario_anterior", "usuario_nuevo", "registrado_por")
            .order_by("-creado_en")
        )
        data = [
            {
                "id": str(h.id),
                "tipo_rol": h.tipo_rol,
                "usuario_anterior_email": h.usuario_anterior.email if h.usuario_anterior_id else None,
                "usuario_anterior_nombre": (
                    h.usuario_anterior.nombre_completo or h.usuario_anterior.email
                ) if h.usuario_anterior_id else None,
                "usuario_nuevo_email": h.usuario_nuevo.email if h.usuario_nuevo_id else None,
                "usuario_nuevo_nombre": (
                    h.usuario_nuevo.nombre_completo or h.usuario_nuevo.email
                ) if h.usuario_nuevo_id else None,
                "deuda_corte_base": f"{h.deuda_corte_base:.2f}",
                "saldo_a_favor_corte_base": f"{h.saldo_a_favor_corte_base:.2f}",
                "motivo": h.motivo,
                "registrado_por": h.registrado_por.nombre_completo or h.registrado_por.email,
                "creado_en": h.creado_en.isoformat(),
            }
            for h in items
        ]
        return Response(data)


urlpatterns = [
    path(
        "condominios/<uuid:pk>/regenerar-codigo/",
        RegenerarCodigoInvitacionView.as_view(),
        name="condominio-regenerar-codigo",
    ),
    path(
        "condominios/<uuid:pk>/solicitar-eliminacion/",
        SolicitarEliminacionCondominioView.as_view(),
        name="condominio-solicitar-eliminacion",
    ),
    path(
        "condominios/<uuid:pk>/eliminar/",
        EliminarCondominioView.as_view(),
        name="condominio-eliminar",
    ),
    path("residentes/solicitudes/", SolicitudAccesoListView.as_view(), name="residentes-solicitudes"),
    path(
        "residentes/solicitudes/<uuid:pk>/resolver/",
        ResolverSolicitudAccesoView.as_view(),
        name="residentes-solicitudes-resolver",
    ),
    path("residentes/crear-directo/", CrearResidenteDirectoView.as_view(), name="residentes-crear-directo"),
    path("inmuebles/plantilla.xlsx", PlantillaInmueblesView.as_view(), name="inmuebles-plantilla"),
    path("inmuebles/importar/", ImportarInmueblesView.as_view(), name="inmuebles-importar"),
    path(
        "inmuebles/<uuid:pk>/historial-titularidad/",
        HistorialTitularidadListView.as_view(),
        name="inmuebles-historial-titularidad",
    ),
    path("cuentas-bancarias/", CuentaBancariaListCreateView.as_view(), name="cuentas-bancarias-list"),
    path("cuentas-bancarias/<uuid:pk>/desactivar/", DesactivarCuentaBancariaView.as_view(), name="cuentas-bancarias-desactivar"),
] + router.urls
