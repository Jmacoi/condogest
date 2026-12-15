import math

from rest_framework.response import Response


def paginar_queryset(
    request,
    queryset,
    serializer_cls,
    *,
    default_limit: int | None = None,
    max_page_size: int = 200,
    serializer_context: dict | None = None,
) -> Response:
    """Paginación opcional retrocompatible:
    - Si llega `?page=` en query_params, devuelve formato paginado estándar:
      `{count, page, page_size, total_pages, results}`.
    - Si NO llega `?page=`, conserva compatibilidad devolviendo la lista directa
      (respetando `default_limit` o `?limit=` si aplica).
    """
    raw_page = (request.query_params.get("page") or "").strip()
    ctx = serializer_context or {}

    if raw_page:
        try:
            page = max(1, int(raw_page))
        except ValueError:
            page = 1
        raw_size = (request.query_params.get("page_size") or "50").strip()
        try:
            page_size = min(max_page_size, max(1, int(raw_size)))
        except ValueError:
            page_size = 50

        total = queryset.count()
        total_pages = max(1, math.ceil(total / page_size))
        start = (page - 1) * page_size
        items = list(queryset[start : start + page_size])
        return Response(
            {
                "count": total,
                "page": page,
                "page_size": page_size,
                "total_pages": total_pages,
                "results": serializer_cls(items, many=True, context=ctx).data,
            }
        )

    raw_limit = (request.query_params.get("limit") or "").strip()
    limit = default_limit
    if raw_limit:
        try:
            limit = min(500, max(1, int(raw_limit)))
        except ValueError:
            pass
    qs_out = queryset[:limit] if limit is not None else queryset
    return Response(serializer_cls(qs_out, many=True, context=ctx).data)
