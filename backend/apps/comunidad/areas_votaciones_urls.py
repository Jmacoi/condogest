from datetime import time
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.urls import path
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.condominios.models import Inmueble
from apps.core.audit import registrar_auditoria
from apps.core.money import q2
from apps.finanzas.services import calcular_deuda_inmueble
from apps.usuarios.models import Rol
from apps.usuarios.permissions import IsCondominioMember

from .models import AreaComun, ReservaAreaComun, ReunionCondominio, VotacionCondominio, VotoResidente

ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA]
WRITE_ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR]


class IsAdminOrJuntaComunidad(IsCondominioMember):
    roles = ADMIN_ROLES
    message = "Solo administradores o Junta pueden realizar esta acción."


class IsAdminComunidad(IsCondominioMember):
    roles = WRITE_ADMIN_ROLES
    message = "Solo administradores pueden realizar esta acción."


# ------------------------------------------------------ Áreas Comunes ------
class AreaComunSerializer(serializers.ModelSerializer):
    class Meta:
        model = AreaComun
        fields = [
            "id",
            "nombre",
            "descripcion",
            "capacidad",
            "requiere_solvencia",
            "costo_reserva_base",
            "horario_inicio",
            "horario_fin",
            "activa",
            "creado_en",
        ]


class AreaComunWriteSerializer(serializers.Serializer):
    nombre = serializers.CharField(max_length=120)
    descripcion = serializers.CharField(required=False, allow_blank=True, default="")
    capacidad = serializers.IntegerField(min_value=1, max_value=1000, default=20)
    requiere_solvencia = serializers.BooleanField(default=True)
    costo_reserva_base = serializers.DecimalField(
        max_digits=12, decimal_places=2, min_value=Decimal("0.00"), default=Decimal("0.00")
    )
    horario_inicio = serializers.TimeField(default=time(8, 0))
    horario_fin = serializers.TimeField(default=time(22, 0))
    activa = serializers.BooleanField(default=True)


class AreaComunListCreateView(APIView):
    permission_classes = [IsCondominioMember]

    def get(self, request):
        qs = AreaComun.objects.filter(condominio=request.condominio).order_by("-activa", "nombre")
        if request.rol not in ADMIN_ROLES:
            qs = qs.filter(activa=True)
        return Response(AreaComunSerializer(qs, many=True).data)

    def post(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            raise PermissionDenied("Solo administradores pueden crear áreas comunes.")
        ser = AreaComunWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data
        if v["horario_fin"] <= v["horario_inicio"]:
            return Response(
                {"detail": "El horario de cierre debe ser posterior al horario de inicio."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        area = AreaComun.objects.create(
            condominio=request.condominio,
            nombre=v["nombre"].strip(),
            descripcion=v.get("descripcion", "").strip(),
            capacidad=v["capacidad"],
            requiere_solvencia=v["requiere_solvencia"],
            costo_reserva_base=q2(v["costo_reserva_base"]),
            horario_inicio=v["horario_inicio"],
            horario_fin=v["horario_fin"],
            activa=v.get("activa", True),
        )
        return Response(AreaComunSerializer(area).data, status=status.HTTP_201_CREATED)


class AreaComunDetailView(APIView):
    permission_classes = [IsAdminComunidad]

    def patch(self, request, pk):
        area = get_object_or_404(AreaComun.objects.filter(condominio=request.condominio), pk=pk)
        ser = AreaComunWriteSerializer(data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data
        for field in (
            "nombre",
            "descripcion",
            "capacidad",
            "requiere_solvencia",
            "costo_reserva_base",
            "horario_inicio",
            "horario_fin",
            "activa",
        ):
            if field in v:
                val = v[field].strip() if isinstance(v[field], str) else v[field]
                setattr(area, field, val)
        if area.horario_fin <= area.horario_inicio:
            return Response(
                {"detail": "El horario de cierre debe ser posterior al horario de inicio."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        area.save()
        return Response(AreaComunSerializer(area).data)


# ------------------------------------------------------------ Reservas -----
class ReservaAreaSerializer(serializers.ModelSerializer):
    area_nombre = serializers.CharField(source="area.nombre", read_only=True)
    inmueble_label = serializers.SerializerMethodField()
    usuario_nombre = serializers.SerializerMethodField()

    class Meta:
        model = ReservaAreaComun
        fields = [
            "id",
            "area",
            "area_nombre",
            "inmueble",
            "inmueble_label",
            "usuario",
            "usuario_nombre",
            "fecha",
            "hora_inicio",
            "hora_fin",
            "estado",
            "nota",
            "motivo_rechazo",
            "creado_en",
        ]

    def get_inmueble_label(self, obj) -> str:
        return str(obj.inmueble)

    def get_usuario_nombre(self, obj) -> str:
        return obj.usuario.nombre_completo or obj.usuario.email


class ReservaCreateSerializer(serializers.Serializer):
    area = serializers.UUIDField()
    inmueble = serializers.UUIDField()
    fecha = serializers.DateField()
    hora_inicio = serializers.TimeField()
    hora_fin = serializers.TimeField()
    nota = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")


class ReservaListCreateView(APIView):
    permission_classes = [IsCondominioMember]

    def get(self, request):
        qs = (
            ReservaAreaComun.objects.filter(condominio=request.condominio)
            .select_related("area", "inmueble", "usuario")
            .order_by("-fecha", "hora_inicio")
        )
        if request.rol not in ADMIN_ROLES:
            mis_inms = Inmueble.objects.filter(condominio=request.condominio).filter(
                Q(propietario=request.user) | Q(inquilino=request.user)
            ).values_list("id", flat=True)
            qs = qs.filter(Q(usuario=request.user) | Q(inmueble_id__in=mis_inms))
        return Response(ReservaAreaSerializer(qs[:120], many=True).data)

    def post(self, request):
        ser = ReservaCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        if v["hora_fin"] <= v["hora_inicio"]:
            return Response(
                {"detail": "La hora de finalización debe ser posterior a la hora de inicio."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            area = (
                AreaComun.objects.select_for_update()
                .filter(condominio=request.condominio, pk=v["area"], activa=True)
                .first()
            )
            if area is None:
                return Response(
                    {"detail": "Área común no encontrada o inactiva en este condominio."},
                    status=status.HTTP_404_NOT_FOUND,
                )

            inmueble = get_object_or_404(
                Inmueble.objects.filter(condominio=request.condominio), pk=v["inmueble"]
            )
            if request.rol not in ADMIN_ROLES and request.user.id not in (
                inmueble.propietario_id,
                inmueble.inquilino_id,
            ):
                raise PermissionDenied("Solo puedes reservar áreas comunes para tus propios inmuebles.")

            if v["hora_inicio"] < area.horario_inicio or v["hora_fin"] > area.horario_fin:
                return Response(
                    {
                        "detail": (
                            f"El horario solicitado está fuera del rango permitido "
                            f"({area.horario_inicio:%H:%M} - {area.horario_fin:%H:%M})."
                        )
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            # Chequeo de solvencia unificado
            if area.requiere_solvencia:
                deuda = calcular_deuda_inmueble(inmueble)
                if deuda > Decimal("0.00"):
                    return Response(
                        {
                            "detail": (
                                f"Esta área requiere estar solvente. El inmueble {inmueble} "
                                f"presenta una deuda pendiente de {deuda:.2f} {request.condominio.moneda_base}."
                            )
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

            # Validación anti-solapamiento con bloqueo sobre el área
            solapada = ReservaAreaComun.objects.filter(
                condominio=request.condominio,
                area=area,
                fecha=v["fecha"],
                estado__in=[ReservaAreaComun.Estado.PENDIENTE, ReservaAreaComun.Estado.APROBADA],
                hora_inicio__lt=v["hora_fin"],
                hora_fin__gt=v["hora_inicio"],
            ).exists()
            if solapada:
                return Response(
                    {"detail": "Ya existe una reserva activa o pendiente en ese horario para esta área."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            reserva = ReservaAreaComun.objects.create(
                condominio=request.condominio,
                area=area,
                inmueble=inmueble,
                usuario=request.user,
                fecha=v["fecha"],
                hora_inicio=v["hora_inicio"],
                hora_fin=v["hora_fin"],
                nota=v.get("nota", "").strip(),
            )
            registrar_auditoria(
                usuario=request.user,
                instancia=reserva,
                accion="solicitar_reserva_area",
                despues={"area": area.nombre, "fecha": str(v["fecha"]), "inmueble": str(inmueble)},
            )
        return Response(ReservaAreaSerializer(reserva).data, status=status.HTTP_201_CREATED)


class ReservaResolverView(APIView):
    permission_classes = [IsCondominioMember]

    def post(self, request, pk):
        accion = (request.data.get("accion") or "").strip().lower()
        motivo = (request.data.get("motivo") or "").strip()[:255]

        reserva = get_object_or_404(
            ReservaAreaComun.objects.filter(condominio=request.condominio).select_related("area", "inmueble"),
            pk=pk,
        )
        if accion == "cancelar":
            if request.rol not in ADMIN_ROLES and reserva.usuario_id != request.user.id:
                raise PermissionDenied("Solo puedes cancelar tus propias reservas.")
            reserva.estado = ReservaAreaComun.Estado.CANCELADA
            reserva.motivo_rechazo = motivo
            reserva.save(update_fields=["estado", "motivo_rechazo", "actualizado_en"])
            return Response(ReservaAreaSerializer(reserva).data)

        if request.rol not in ADMIN_ROLES:
            raise PermissionDenied("Solo administradores o Junta pueden aprobar o rechazar reservas.")
        if accion not in ("aprobar", "rechazar"):
            return Response({"detail": "Acción inválida (use aprobar, rechazar o cancelar)."}, status=400)
        if reserva.estado != ReservaAreaComun.Estado.PENDIENTE:
            return Response({"detail": f"La reserva ya está en estado '{reserva.estado}'."}, status=400)

        gasto_generado_id = None
        with transaction.atomic():
            reserva.estado = (
                ReservaAreaComun.Estado.APROBADA if accion == "aprobar" else ReservaAreaComun.Estado.RECHAZADA
            )
            reserva.motivo_rechazo = motivo if accion == "rechazar" else ""
            reserva.revisado_por = request.user
            reserva.save(update_fields=["estado", "motivo_rechazo", "revisado_por", "actualizado_en"])

            # Cobro automático: si el área tiene costo > 0 y existe periodo en borrador, crear cargo individual
            if (
                accion == "aprobar"
                and (reserva.area.costo_reserva_base or Decimal("0.00")) > Decimal("0.00")
            ):
                from apps.finanzas.models import Gasto, Periodo

                periodo_id = (request.data.get("periodo_id") or "").strip() or None
                if periodo_id:
                    periodo = Periodo.objects.filter(
                        condominio=request.condominio, pk=periodo_id, estado=Periodo.Estado.BORRADOR
                    ).first()
                else:
                    periodo = (
                        Periodo.objects.filter(
                            condominio=request.condominio,
                            estado=Periodo.Estado.BORRADOR,
                            tipo_cuota=Periodo.TipoCuota.ORDINARIA,
                        )
                        .order_by("-anio", "-mes")
                        .first()
                    )
                if periodo is not None:
                    gasto = Gasto.objects.create(
                        condominio=request.condominio,
                        periodo=periodo,
                        categoria=f"Reserva Área Común — {reserva.area.nombre}",
                        proveedor=reserva.area.nombre,
                        descripcion=(
                            f"Reserva {reserva.fecha} ({reserva.hora_inicio:%H:%M}-{reserva.hora_fin:%H:%M}) "
                            f"unidad {reserva.inmueble}"
                        ),
                        monto_base=reserva.area.costo_reserva_base,
                        tipo_reparto=Gasto.Reparto.INDIVIDUAL,
                        inmueble=reserva.inmueble,
                    )
                    gasto_generado_id = str(gasto.id)

            registrar_auditoria(
                usuario=request.user,
                instancia=reserva,
                accion=f"reserva_{accion}",
                despues={
                    "estado": reserva.estado,
                    "motivo": reserva.motivo_rechazo,
                    "gasto_generado_id": gasto_generado_id,
                },
            )
        payload = ReservaAreaSerializer(reserva).data
        payload["gasto_generado_id"] = gasto_generado_id
        return Response(payload)


# ---------------------------------------------------------- Votaciones -----
def _calcular_resultados_votacion(votacion: VotacionCondominio) -> dict:
    votos = list(VotoResidente.objects.filter(votacion=votacion))
    total_votos = len(votos)
    total_alicuota = sum((v.alicuota_snapshot for v in votos), Decimal("0.00000"))

    detalle = []
    for opt in votacion.opciones:
        v_opt = [v for v in votos if v.opcion == opt]
        cant = len(v_opt)
        alic = sum((v.alicuota_snapshot for v in v_opt), Decimal("0.00000"))
        if votacion.modo_conteo == VotacionCondominio.ModoConteo.POR_ALICUOTA:
            pct = q2((alic / total_alicuota) * Decimal("100")) if total_alicuota > 0 else Decimal("0.00")
        else:
            pct = q2((Decimal(cant) / Decimal(total_votos)) * Decimal("100")) if total_votos > 0 else Decimal("0.00")
        detalle.append(
            {
                "opcion": opt,
                "votos": cant,
                "alicuota_total": f"{alic:.5f}",
                "porcentaje": f"{pct:.2f}",
            }
        )

    return {
        "votacion_id": str(votacion.id),
        "titulo": votacion.titulo,
        "modo_conteo": votacion.modo_conteo,
        "estado": votacion.estado,
        "total_votos": total_votos,
        "total_alicuota": f"{total_alicuota:.5f}",
        "resultados": detalle,
    }


class VotacionSerializer(serializers.ModelSerializer):
    resultados = serializers.SerializerMethodField()
    mis_votos_inmuebles = serializers.SerializerMethodField()
    abierta_vigente = serializers.SerializerMethodField()

    class Meta:
        model = VotacionCondominio
        fields = [
            "id",
            "titulo",
            "descripcion",
            "reunion",
            "modo_conteo",
            "opciones",
            "fecha_cierre",
            "estado",
            "abierta_vigente",
            "resultados",
            "mis_votos_inmuebles",
            "creado_en",
        ]

    def get_resultados(self, obj) -> dict:
        return _calcular_resultados_votacion(obj)

    def get_abierta_vigente(self, obj) -> bool:
        return obj.estado == VotacionCondominio.Estado.ABIERTA and timezone.now() <= obj.fecha_cierre

    def get_mis_votos_inmuebles(self, obj) -> list[dict]:
        user = self.context.get("user")
        if not user:
            return []
        votos = VotoResidente.objects.filter(votacion=obj, usuario=user).select_related("inmueble")
        return [{"inmueble_id": str(v.inmueble_id), "inmueble_label": str(v.inmueble), "opcion": v.opcion} for v in votos]


class VotacionCreateSerializer(serializers.Serializer):
    titulo = serializers.CharField(max_length=160)
    descripcion = serializers.CharField(required=False, allow_blank=True, default="")
    reunion = serializers.UUIDField(required=False, allow_null=True)
    modo_conteo = serializers.ChoiceField(
        choices=VotacionCondominio.ModoConteo.choices, default=VotacionCondominio.ModoConteo.POR_UNIDAD
    )
    opciones = serializers.ListField(
        child=serializers.CharField(max_length=160), min_length=2, max_length=10
    )
    fecha_cierre = serializers.DateTimeField()


class VotacionListCreateView(APIView):
    permission_classes = [IsCondominioMember]

    def get(self, request):
        qs = VotacionCondominio.objects.filter(condominio=request.condominio).order_by("-creado_en")[:50]
        return Response(VotacionSerializer(qs, many=True, context={"user": request.user}).data)

    def post(self, request):
        if request.rol not in ADMIN_ROLES:
            raise PermissionDenied("Solo administradores o Junta pueden crear votaciones.")
        data = request.data.copy()
        if data.get("reunion") == "":
            data["reunion"] = None
        ser = VotacionCreateSerializer(data=data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        opciones_limpias = []
        for opt in v["opciones"]:
            o = opt.strip()
            if o and o not in opciones_limpias:
                opciones_limpias.append(o)
        if len(opciones_limpias) < 2:
            return Response({"detail": "Debes ingresar al menos 2 opciones distintas."}, status=400)

        reunion = None
        if v.get("reunion"):
            reunion = get_object_or_404(
                ReunionCondominio.objects.filter(condominio=request.condominio), pk=v["reunion"]
            )

        vot = VotacionCondominio.objects.create(
            condominio=request.condominio,
            titulo=v["titulo"].strip(),
            descripcion=v.get("descripcion", "").strip(),
            reunion=reunion,
            modo_conteo=v["modo_conteo"],
            opciones=opciones_limpias,
            fecha_cierre=v["fecha_cierre"],
            creado_por=request.user,
        )
        registrar_auditoria(
            usuario=request.user,
            instancia=vot,
            accion="crear_votacion",
            despues={"titulo": vot.titulo, "modo_conteo": vot.modo_conteo, "opciones": opciones_limpias},
        )
        return Response(
            VotacionSerializer(vot, context={"user": request.user}).data,
            status=status.HTTP_201_CREATED,
        )


class VotacionDetailView(APIView):
    permission_classes = [IsAdminOrJuntaComunidad]

    def patch(self, request, pk):
        vot = get_object_or_404(VotacionCondominio.objects.filter(condominio=request.condominio), pk=pk)
        estado = (request.data.get("estado") or "").strip()
        if estado in (VotacionCondominio.Estado.ABIERTA, VotacionCondominio.Estado.CERRADA):
            vot.estado = estado
            vot.save(update_fields=["estado", "actualizado_en"])
        return Response(VotacionSerializer(vot, context={"user": request.user}).data)


class VotacionVotarView(APIView):
    permission_classes = [IsCondominioMember]

    def post(self, request, pk):
        vot = get_object_or_404(VotacionCondominio.objects.filter(condominio=request.condominio), pk=pk)
        if vot.estado != VotacionCondominio.Estado.ABIERTA or timezone.now() > vot.fecha_cierre:
            return Response(
                {"detail": "Esta votación ya está cerrada o superó su fecha límite."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        inmueble_id = request.data.get("inmueble")
        opcion = str(request.data.get("opcion") or "").strip()
        if opcion not in vot.opciones:
            return Response({"detail": "Opción de voto inválida."}, status=status.HTTP_400_BAD_REQUEST)

        inmueble = get_object_or_404(Inmueble.objects.filter(condominio=request.condominio), pk=inmueble_id)
        if request.rol not in ADMIN_ROLES and request.user.id not in (
            inmueble.propietario_id,
            inmueble.inquilino_id,
        ):
            raise PermissionDenied("Solo puedes votar en representación de tus propios inmuebles.")

        try:
            with transaction.atomic():
                VotoResidente.objects.create(
                    condominio=request.condominio,
                    votacion=vot,
                    inmueble=inmueble,
                    usuario=request.user,
                    opcion=opcion,
                    alicuota_snapshot=inmueble.alicuota,
                )
        except IntegrityError:
            return Response(
                {"detail": f"El inmueble {inmueble} ya registró su voto en esta votación."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(_calcular_resultados_votacion(vot), status=status.HTTP_201_CREATED)


class VotacionResultadosView(APIView):
    permission_classes = [IsCondominioMember]

    def get(self, request, pk):
        vot = get_object_or_404(VotacionCondominio.objects.filter(condominio=request.condominio), pk=pk)
        return Response(_calcular_resultados_votacion(vot))


urlpatterns = [
    path("areas-comunes/", AreaComunListCreateView.as_view(), name="areas-comunes-list"),
    path("areas-comunes/<uuid:pk>/", AreaComunDetailView.as_view(), name="areas-comunes-detail"),
    path("reservas/", ReservaListCreateView.as_view(), name="reservas-list"),
    path("reservas/<uuid:pk>/resolver/", ReservaResolverView.as_view(), name="reservas-resolver"),
    path("votaciones/", VotacionListCreateView.as_view(), name="votaciones-list"),
    path("votaciones/<uuid:pk>/", VotacionDetailView.as_view(), name="votaciones-detail"),
    path("votaciones/<uuid:pk>/votar/", VotacionVotarView.as_view(), name="votaciones-votar"),
    path("votaciones/<uuid:pk>/resultados/", VotacionResultadosView.as_view(), name="votaciones-resultados"),
]
