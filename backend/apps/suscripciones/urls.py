from django.urls import path
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.condominios.models import Inmueble
from apps.core.money import ServicioError
from apps.usuarios.models import Rol
from apps.usuarios.permissions import IsCondominioMember

from .models import PlanSuscripcion
from .services import (
    activar_plan_y_limpiar_demo,
    asegurar_planes_default,
    cambiar_plan,
    limite_inmuebles_plan,
    obtener_suscripcion,
)

ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA]
WRITE_ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR]


class IsAdminOrJunta(IsCondominioMember):
    roles = ADMIN_ROLES
    message = "Se requiere rol de administración o junta."


class IsAdminWrite(IsCondominioMember):
    roles = WRITE_ADMIN_ROLES
    message = "Solo administradores pueden modificar el plan del condominio."


class PlanSuscripcionSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlanSuscripcion
        fields = [
            "id",
            "codigo",
            "nombre",
            "descripcion",
            "max_inmuebles",
            "precio_mensual_base",
            "permite_notificacion_morosos",
            "permite_estadisticas_avanzadas",
            "permite_categorias_jerarquicas",
            "orden",
        ]


class SuscripcionActualView(APIView):
    permission_classes = [IsAdminOrJunta]

    def get(self, request):
        susc = obtener_suscripcion(request.condominio)
        planes = PlanSuscripcion.objects.filter(activo=True).order_by("orden", "precio_mensual_base")
        usados = Inmueble.objects.filter(condominio=request.condominio).count()
        limite = limite_inmuebles_plan(susc)
        pct = round((usados / limite) * 100, 1) if limite > 0 else 0.0
        return Response(
            {
                "suscripcion": {
                    "id": str(susc.id),
                    "estado": susc.estado,
                    "fecha_inicio": str(susc.fecha_inicio),
                    "fecha_fin": str(susc.fecha_fin) if susc.fecha_fin else None,
                    "plan": PlanSuscripcionSerializer(susc.plan).data,
                    "inmuebles_usados": usados,
                    "limite_inmuebles": limite,
                    "porcentaje_uso": pct,
                },
                "planes": PlanSuscripcionSerializer(planes, many=True).data,
            }
        )


class CambiarPlanView(APIView):
    permission_classes = [IsAdminWrite]

    def post(self, request):
        codigo = (request.data.get("plan_codigo") or "").strip()
        try:
            susc = cambiar_plan(request.condominio, codigo, request.user)
        except ServicioError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        asegurar_planes_default()
        usados = Inmueble.objects.filter(condominio=request.condominio).count()
        limite = limite_inmuebles_plan(susc)
        return Response(
            {
                "id": str(susc.id),
                "estado": susc.estado,
                "plan": PlanSuscripcionSerializer(susc.plan).data,
                "inmuebles_usados": usados,
                "limite_inmuebles": limite,
            },
            status=status.HTTP_200_OK,
        )


class ActivarPlanDemoView(APIView):
    permission_classes = [IsAdminWrite]

    def post(self, request):
        from apps.usuarios.urls import _serialize_me

        codigo = (request.data.get("plan_codigo") or "").strip()
        try:
            res = activar_plan_y_limpiar_demo(request.condominio, codigo, request.user)
        except ServicioError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {
                "plan": PlanSuscripcionSerializer(res["plan"]).data,
                "requiere_onboarding": res["requiere_onboarding"],
                "demo_limpiado": res["demo_limpiado"],
                "usuario": _serialize_me(request.user),
            },
            status=status.HTTP_200_OK,
        )


urlpatterns = [
    path("suscripcion/actual/", SuscripcionActualView.as_view(), name="suscripcion-actual"),
    path("suscripcion/cambiar/", CambiarPlanView.as_view(), name="suscripcion-cambiar"),
    path("suscripcion/activar-plan/", ActivarPlanDemoView.as_view(), name="suscripcion-activar-plan"),
]
