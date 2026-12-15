from django.http import HttpResponse
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.generics import get_object_or_404
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.notificaciones import notificar_aviso_emitido, notificar_pago_aprobado
from apps.finanzas.models import AvisoCobro, Periodo
from apps.pagos.models import Pago
from apps.condominios.models import Inmueble
from apps.usuarios.models import Rol
from apps.usuarios.permissions import IsCondominioMember

from . import excel, pdf

ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA]


class IsCondominioAdmin(IsCondominioMember):
    roles = ADMIN_ROLES
    message = "Se requiere rol de administración."


def _descarga(contenido, content_type, nombre):
    resp = HttpResponse(contenido, content_type=content_type)
    resp["Content-Disposition"] = f'attachment; filename="{nombre}"'
    return resp


def _verificar_acceso(request, inmueble):
    """Administración ve todo; propietario/inquilino solo su propio inmueble."""
    if request.rol in ADMIN_ROLES:
        return
    if request.user.id not in (inmueble.propietario_id, inmueble.inquilino_id):
        raise PermissionDenied("No tiene acceso a documentos de este inmueble.")


class AvisoPdfView(APIView):
    permission_classes = [IsCondominioMember]

    def get(self, request, pk):
        aviso = get_object_or_404(
            AvisoCobro.objects.filter(condominio=request.condominio).select_related("condominio", "inmueble__propietario", "periodo"), pk=pk
        )
        _verificar_acceso(request, aviso.inmueble)
        return _descarga(pdf.aviso_pdf(aviso), "application/pdf", f"aviso-{aviso.numero_recibo}.pdf")


class ReciboPdfView(APIView):
    permission_classes = [IsCondominioMember]

    def get(self, request, pk):
        pago = get_object_or_404(
            Pago.objects.filter(condominio=request.condominio).select_related("condominio", "inmueble", "validado_por"), pk=pk
        )
        _verificar_acceso(request, pago.inmueble)
        if pago.estado != Pago.Estado.APROBADO:
            raise ValidationError("Solo hay recibo de pagos aprobados.")
        return _descarga(pdf.recibo_pdf(pago), "application/pdf", f"recibo-{pago.id}.pdf")


class EnviarAvisoCorreoView(APIView):
    permission_classes = [IsCondominioAdmin]

    def post(self, request, pk):
        aviso = get_object_or_404(
            AvisoCobro.objects.filter(condominio=request.condominio).select_related(
                "condominio", "inmueble__propietario", "inmueble__inquilino", "periodo"
            ),
            pk=pk,
        )
        try:
            enviados = notificar_aviso_emitido(aviso, forzar=True)
        except Exception as exc:
            return Response({"detail": f"Error enviando aviso por correo: {exc}"}, status=status.HTTP_400_BAD_REQUEST)
        if enviados == 0:
            return Response(
                {"detail": "El inmueble no tiene correos registrados para enviar el aviso."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response({"detail": f"Aviso #{aviso.numero_recibo} enviado por correo ({enviados} destinatario/s)."})


class EnviarReciboCorreoView(APIView):
    permission_classes = [IsCondominioAdmin]

    def post(self, request, pk):
        pago = get_object_or_404(
            Pago.objects.filter(condominio=request.condominio).select_related(
                "condominio", "inmueble__propietario", "inmueble__inquilino", "usuario_reporta"
            ),
            pk=pk,
        )
        if pago.estado != Pago.Estado.APROBADO:
            raise ValidationError("Solo se pueden enviar recibos de pagos aprobados.")
        try:
            enviados = notificar_pago_aprobado(pago, forzar=True)
        except Exception as exc:
            return Response({"detail": f"Error enviando recibo por correo: {exc}"}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"detail": f"Recibo enviado por correo ({enviados} destinatario/s)."})


class SolvenciaPdfView(APIView):
    permission_classes = [IsCondominioMember]

    def get(self, request, pk):
        inmueble = get_object_or_404(
            Inmueble.objects.filter(condominio=request.condominio).select_related("condominio", "propietario"), pk=pk
        )
        _verificar_acceso(request, inmueble)
        deuda = pdf.deuda_inmueble(inmueble)
        if deuda > 0:
            raise ValidationError(
                f"El inmueble tiene deuda pendiente ({deuda}); no se puede emitir la carta de solvencia."
            )
        return _descarga(pdf.solvencia_pdf(inmueble), "application/pdf", f"solvencia-{inmueble.identificador}.pdf")


class MorosidadXlsxView(APIView):
    permission_classes = [IsCondominioAdmin]

    def get(self, request):
        return _descarga(excel.morosidad_xlsx(request.condominio), excel.XLSX, "morosidad.xlsx")


class GastosXlsxView(APIView):
    permission_classes = [IsCondominioAdmin]

    def get(self, request):
        periodo = None
        if request.query_params.get("periodo"):
            periodo = get_object_or_404(Periodo.objects.filter(condominio=request.condominio), pk=request.query_params["periodo"])
        return _descarga(excel.gastos_xlsx(request.condominio, periodo), excel.XLSX, "gastos.xlsx")


class PagosXlsxView(APIView):
    permission_classes = [IsCondominioAdmin]

    def get(self, request):
        return _descarga(excel.pagos_xlsx(request.condominio), excel.XLSX, "pagos-conciliados.xlsx")


class InmueblesXlsxView(APIView):
    permission_classes = [IsCondominioAdmin]

    def get(self, request):
        return _descarga(excel.inmuebles_xlsx(request.condominio), excel.XLSX, "inmuebles.xlsx")


class LibroBancosXlsxView(APIView):
    permission_classes = [IsCondominioAdmin]

    def get(self, request):
        return _descarga(excel.libro_bancos_xlsx(request.condominio), excel.XLSX, "libro-bancos.xlsx")


class BalancePeriodoJsonView(APIView):
    permission_classes = [IsCondominioAdmin]

    def get(self, request, pk):
        periodo = get_object_or_404(
            Periodo.objects.filter(condominio=request.condominio).select_related("condominio"),
            pk=pk,
        )
        return Response(pdf.contexto_balance_periodo(periodo))


class BalancePeriodoPdfView(APIView):
    permission_classes = [IsCondominioAdmin]

    def get(self, request, pk):
        periodo = get_object_or_404(
            Periodo.objects.filter(condominio=request.condominio).select_related("condominio"),
            pk=pk,
        )
        return _descarga(
            pdf.balance_periodo_pdf(periodo),
            "application/pdf",
            f"balance-{periodo.anio}-{periodo.mes:02d}.pdf",
        )

