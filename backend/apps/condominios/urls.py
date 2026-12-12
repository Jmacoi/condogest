from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.http import HttpResponse
from django.urls import path
from rest_framework import serializers, status, viewsets
from rest_framework.generics import get_object_or_404
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.routers import DefaultRouter
from rest_framework.views import APIView

from apps.core.audit import registrar_auditoria
from apps.core.money import ServicioError, q2
from apps.finanzas.models import AvisoCobro
from apps.finanzas.services import _ids_grupo_y_descendientes
from apps.suscripciones.models import PlanSuscripcion, SuscripcionCondominio
from apps.suscripciones.services import asegurar_planes_default, verificar_cupo_inmuebles
from apps.usuarios.models import MiembroCondominio, Rol, Usuario
from apps.usuarios.permissions import IsCondominioMember

from .importador import ImportacionError, importar_inmuebles
from .models import Condominio, CuentaBancariaCondominio, GrupoInmueble, Inmueble, Moneda
from .plantilla import XLSX_CONTENT_TYPE, generar_plantilla_inmuebles_xlsx

MAX_BYTES = 5 * 1024 * 1024
ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA]
WRITE_ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR]


class IsAdminCondominio(IsCondominioMember):
    roles = WRITE_ADMIN_ROLES
    message = "Solo administradores pueden gestionar inmuebles."


class GrupoInmuebleSerializer(serializers.ModelSerializer):
    ruta_completa = serializers.CharField(read_only=True)
    cantidad_inmuebles = serializers.SerializerMethodField()

    class Meta:
        model = GrupoInmueble
        fields = ["id", "nombre", "tipo", "padre", "orden", "ruta_completa", "cantidad_inmuebles"]

    def get_cantidad_inmuebles(self, obj) -> int:
        return obj.inmuebles.count()


class GrupoInmuebleWriteSerializer(serializers.Serializer):
    nombre = serializers.CharField(max_length=80)
    tipo = serializers.ChoiceField(choices=GrupoInmueble.Tipo.choices, default=GrupoInmueble.Tipo.TORRE)
    padre = serializers.UUIDField(required=False, allow_null=True)
    orden = serializers.IntegerField(min_value=0, max_value=9999, required=False, default=0)


class GrupoInmuebleViewSet(viewsets.ViewSet):
    permission_classes = [IsCondominioMember]

    def list(self, request):
        qs = (
            GrupoInmueble.objects.filter(condominio=request.condominio)
            .select_related("padre")
            .prefetch_related("inmuebles")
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
            grupo.save()
        except IntegrityError:
            return Response({"detail": "Ya existe una categoría con ese nombre en el mismo nivel."}, status=400)
        return Response(GrupoInmuebleSerializer(grupo).data)


class InmuebleSerializer(serializers.ModelSerializer):
    propietario_email = serializers.SerializerMethodField()
    propietario_nombre = serializers.SerializerMethodField()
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
            "inquilino_email",
            "deuda_base",
            "es_moroso",
        ]

    def get_propietario_email(self, obj) -> str:
        return obj.propietario.email if obj.propietario_id else ""

    def get_propietario_nombre(self, obj) -> str:
        return obj.propietario.nombre_completo if obj.propietario_id else ""

    def get_inquilino_email(self, obj) -> str | None:
        return obj.inquilino.email if obj.inquilino_id else None

    def get_grupo_nombre(self, obj) -> str | None:
        return obj.grupo.ruta_completa if obj.grupo_id else None

    def _calc_deuda(self, obj) -> Decimal:
        avisos = obj.avisos.filter(estado__in=[AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL])
        deuda_avisos = sum((a.monto_total_base - a.monto_pagado_base for a in avisos), Decimal("0"))
        return q2(deuda_avisos + (obj.deuda_inicial_base or Decimal("0")))

    def get_deuda_base(self, obj) -> str:
        return f"{self._calc_deuda(obj):.2f}"

    def get_es_moroso(self, obj) -> bool:
        return bool(obj.moroso_manual or self._calc_deuda(obj) > Decimal("0"))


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


class InmuebleViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = InmuebleSerializer
    permission_classes = [IsCondominioMember]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Inmueble.objects.none()
        qs = (
            Inmueble.objects.filter(condominio=self.request.condominio)
            .select_related("propietario", "inquilino", "grupo__padre")
            .prefetch_related("avisos")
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
                    MiembroCondominio.objects.get_or_create(
                        usuario=prop, condominio=request.condominio, defaults={"rol": Rol.PROPIETARIO}
                    )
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
                    moroso_manual=data["moroso_manual"],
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
            "deuda_inicial_base": str(inmueble.deuda_inicial_base),
            "moroso_manual": inmueble.moroso_manual,
        }
        with transaction.atomic():
            if "estado_ocupacion" in data:
                inmueble.estado_ocupacion = data["estado_ocupacion"]
                if data["estado_ocupacion"] == Inmueble.EstadoOcupacion.SIN_INQUILINO and not (
                    data.get("propietario_email") or ""
                ).strip():
                    if "propietario_email" in data:
                        inmueble.propietario = None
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
                    MiembroCondominio.objects.get_or_create(
                        usuario=prop, condominio=request.condominio, defaults={"rol": Rol.PROPIETARIO}
                    )
                    inmueble.propietario = prop
                elif inmueble.estado_ocupacion == Inmueble.EstadoOcupacion.SIN_INQUILINO:
                    inmueble.propietario = None
            if "grupo" in data:
                inmueble.grupo = (
                    get_object_or_404(GrupoInmueble.objects.filter(condominio=request.condominio), pk=data["grupo"])
                    if data["grupo"]
                    else None
                )
            for field in (
                "torre_o_zona",
                "identificador",
                "tipo_unidad",
                "piso_o_nivel",
                "alicuota",
                "saldo_a_favor_base",
                "deuda_inicial_base",
                "moroso_manual",
            ):
                if field in data:
                    val = data[field].strip() if isinstance(data[field], str) else data[field]
                    setattr(inmueble, field, val)
            inmueble.save()
            registrar_auditoria(
                request.user,
                inmueble,
                "editar_inmueble",
                antes,
                {
                    "estado_ocupacion": inmueble.estado_ocupacion,
                    "deuda_inicial_base": str(inmueble.deuda_inicial_base),
                    "moroso_manual": inmueble.moroso_manual,
                },
                condominio_id=request.condominio.id,
            )
        return Response(InmuebleSerializer(inmueble).data, status=status.HTTP_200_OK)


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


router = DefaultRouter()
router.register("condominios", CondominioViewSet, basename="condominio")
router.register("inmuebles", InmuebleViewSet, basename="inmueble")
router.register("grupos-inmuebles", GrupoInmuebleViewSet, basename="grupo-inmueble")
urlpatterns = [
    path("inmuebles/plantilla.xlsx", PlantillaInmueblesView.as_view(), name="inmuebles-plantilla"),
    path("inmuebles/importar/", ImportarInmueblesView.as_view(), name="inmuebles-importar"),
    path("cuentas-bancarias/", CuentaBancariaListCreateView.as_view(), name="cuentas-bancarias-list"),
    path("cuentas-bancarias/<uuid:pk>/desactivar/", DesactivarCuentaBancariaView.as_view(), name="cuentas-bancarias-desactivar"),
] + router.urls
