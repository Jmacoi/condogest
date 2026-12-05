from django.urls import path
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.condominios.models import Condominio

from .models import MiembroCondominio


class CondominioResumenSerializer(serializers.ModelSerializer):
    class Meta:
        model = Condominio
        fields = [
            "id",
            "nombre",
            "rif",
            "direccion",
            "moneda_base",
            "metodo_calculo",
            "porcentaje_fondo_reserva",
            "dia_vencimiento",
        ]


class MembresiaSerializer(serializers.ModelSerializer):
    condominio = CondominioResumenSerializer(read_only=True)

    class Meta:
        model = MiembroCondominio
        fields = ["id", "rol", "condominio"]


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        membresias = (
            MiembroCondominio.objects.select_related("condominio")
            .filter(usuario=user, activo=True, condominio__activo=True)
            .order_by("condominio__nombre")
        )
        return Response(
            {
                "id": str(user.id),
                "email": user.email,
                "nombre_completo": user.nombre_completo,
                "telefono": user.telefono,
                "membresias": MembresiaSerializer(membresias, many=True).data,
            }
        )


urlpatterns = [
    path("me/", MeView.as_view(), name="auth-me"),
]

