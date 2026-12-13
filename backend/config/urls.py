from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.core.cache import cache
from django.db import connection
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework import status
from rest_framework.permissions import AllowAny, BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from apps.usuarios.throttles import LoginRateThrottle, RefreshRateThrottle


class IsDebugOrAdminUser(BasePermission):
    """Permite acceso libre en desarrollo (DEBUG=True) y exige staff/admin en producción."""

    def has_permission(self, request, view):
        if settings.DEBUG:
            return True
        return bool(request.user and request.user.is_authenticated and request.user.is_staff)


class ThrottledTokenObtainPairView(TokenObtainPairView):
    throttle_classes = [LoginRateThrottle]


class ThrottledTokenRefreshView(TokenRefreshView):
    throttle_classes = [RefreshRateThrottle]


class HealthCheckView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        checks = {"status": "ok", "db": "ok", "redis": "ok"}
        http_status = status.HTTP_200_OK
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
        except Exception as exc:
            checks["status"] = "error"
            checks["db"] = f"error: {exc.__class__.__name__}"
            http_status = status.HTTP_503_SERVICE_UNAVAILABLE

        try:
            cache.set("healthcheck_ping", "1", timeout=5)
            if cache.get("healthcheck_ping") != "1":
                raise RuntimeError("Cache read mismatch")
        except Exception as exc:
            checks["status"] = "error"
            checks["redis"] = f"error: {exc.__class__.__name__}"
            http_status = status.HTTP_503_SERVICE_UNAVAILABLE

        return Response(checks, status=http_status)


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", HealthCheckView.as_view(), name="health-check"),
    path("api/auth/login/", ThrottledTokenObtainPairView.as_view(), name="token_obtain_pair"),
    path("api/auth/refresh/", ThrottledTokenRefreshView.as_view(), name="token_refresh"),
    path("api/auth/", include("apps.usuarios.urls")),
    path(
        "api/schema/",
        SpectacularAPIView.as_view(permission_classes=[IsDebugOrAdminUser]),
        name="schema",
    ),
    path(
        "api/docs/",
        SpectacularSwaggerView.as_view(url_name="schema", permission_classes=[IsDebugOrAdminUser]),
        name="swagger",
    ),
    path("api/reportes/", include("apps.reportes.urls")),
    path("api/", include("apps.core.urls")),
    path("api/", include("apps.condominios.urls")),
    path("api/", include("apps.condominios.equipo_urls")),
    path("api/", include("apps.finanzas.urls")),
    path("api/", include("apps.finanzas.tesoreria_urls")),
    path("api/", include("apps.finanzas.proveedores_urls")),
    path("api/", include("apps.pagos.urls")),
    path("api/", include("apps.suscripciones.urls")),
    path("api/", include("apps.comunidad.urls")),
    path("api/", include("apps.comunidad.mantenimiento_urls")),
    path("api/", include("apps.comunidad.areas_votaciones_urls")),
    path("api/", include("apps.nomina.urls")),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
