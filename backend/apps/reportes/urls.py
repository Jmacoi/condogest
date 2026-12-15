from django.urls import path

from . import views

urlpatterns = [
    path("avisos/<uuid:pk>/pdf/", views.AvisoPdfView.as_view(), name="aviso-pdf"),
    path("avisos/<uuid:pk>/enviar-correo/", views.EnviarAvisoCorreoView.as_view(), name="aviso-enviar-correo"),
    path("pagos/<uuid:pk>/recibo/", views.ReciboPdfView.as_view(), name="recibo-pdf"),
    path("pagos/<uuid:pk>/enviar-recibo/", views.EnviarReciboCorreoView.as_view(), name="recibo-enviar-correo"),
    path("inmuebles/<uuid:pk>/solvencia/", views.SolvenciaPdfView.as_view(), name="solvencia-pdf"),
    path("morosidad.xlsx", views.MorosidadXlsxView.as_view(), name="morosidad-xlsx"),
    path("gastos.xlsx", views.GastosXlsxView.as_view(), name="gastos-xlsx"),
    path("pagos.xlsx", views.PagosXlsxView.as_view(), name="pagos-xlsx"),
    path("inmuebles.xlsx", views.InmueblesXlsxView.as_view(), name="inmuebles-xlsx"),
    path("libro-bancos.xlsx", views.LibroBancosXlsxView.as_view(), name="libro-bancos-xlsx"),
    path("periodos/<uuid:pk>/balance/", views.BalancePeriodoJsonView.as_view(), name="periodo-balance-json"),
    path("periodos/<uuid:pk>/balance-pdf/", views.BalancePeriodoPdfView.as_view(), name="periodo-balance-pdf"),
]

