from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.urls import path
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from apps.condominios.models import Condominio

from .demo import crear_entorno_demo
from .models import MiembroCondominio, Usuario
from .throttles import RegisterRateThrottle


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
            "es_demo",
        ]


class MembresiaSerializer(serializers.ModelSerializer):
    condominio = CondominioResumenSerializer(read_only=True)

    class Meta:
        model = MiembroCondominio
        fields = ["id", "rol", "condominio"]


def _serialize_me(user: Usuario) -> dict:
    membresias = (
        MiembroCondominio.objects.select_related("condominio")
        .filter(usuario=user, activo=True, condominio__activo=True)
        .order_by("condominio__nombre")
    )
    return {
        "id": str(user.id),
        "email": user.email,
        "nombre_completo": user.nombre_completo,
        "telefono": user.telefono,
        "membresias": MembresiaSerializer(membresias, many=True).data,
    }


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(_serialize_me(request.user))


class RegistroSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=8)
    nombre_completo = serializers.CharField(max_length=150)
    telefono = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")

    def validate_email(self, value: str) -> str:
        email = value.strip().lower()
        if Usuario.objects.filter(email__iexact=email).exists():
            raise serializers.ValidationError("Ya existe una cuenta registrada con este correo electrónico.")
        return email

    def validate_nombre_completo(self, value: str) -> str:
        nombre = value.strip()
        if len(nombre) < 2:
            raise serializers.ValidationError("Ingresa tu nombre completo.")
        return nombre

    def validate_password(self, value: str) -> str:
        try:
            validate_password(value)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(list(exc.messages))
        return value


class RegistroView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [RegisterRateThrottle]

    def post(self, request):
        serializer = RegistroSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        with transaction.atomic():
            user = Usuario.objects.create_user(
                email=data["email"],
                password=data["password"],
                nombre_completo=data["nombre_completo"],
                telefono=data.get("telefono", ""),
            )
            crear_entorno_demo(user)

        refresh = RefreshToken.for_user(user)
        return Response(
            {
                "access": str(refresh.access_token),
                "refresh": str(refresh),
                "usuario": _serialize_me(user),
            },
            status=status.HTTP_201_CREATED,
        )


urlpatterns = [
    path("me/", MeView.as_view(), name="auth-me"),
    path("registro/", RegistroView.as_view(), name="auth-registro"),
]

