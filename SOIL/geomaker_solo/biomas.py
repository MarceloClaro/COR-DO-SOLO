"""Bioma do ponto de coleta pelos limites oficiais do IBGE (funciona off-line)."""
import math

from .dados import BIOMAS, FONTE_BIOMAS

DISTANCIA_MAX_KM = 100  # pontos no litoral/água até 100 km recebem o bioma mais próximo


def _dentro(x, y, anel):
    dentro = False
    j = len(anel) - 1
    for i in range(len(anel)):
        xi, yi = anel[i]
        xj, yj = anel[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            dentro = not dentro
        j = i
    return dentro


def _dist_segmento_km(x, y, a, b, kx):
    ax, ay = (a[0] - x) * kx, a[1] - y
    bx, by = (b[0] - x) * kx, b[1] - y
    dx, dy = bx - ax, by - ay
    t = 0.0 if dx == 0 and dy == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / (dx * dx + dy * dy)))
    px, py = ax + t * dx, ay + t * dy
    return math.hypot(px, py) * 111.32


def detectar_bioma(lat, lon):
    """Retorna {'nome', 'dentro', 'distancia_km', 'fonte'}; nome None se fora do Brasil."""
    base = {"fonte": FONTE_BIOMAS}
    if lat is None or lon is None or not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return {**base, "nome": None, "dentro": False, "distancia_km": None}
    for nome, poligonos in BIOMAS.items():
        for pol in poligonos:
            if _dentro(lon, lat, pol[0]) and not any(_dentro(lon, lat, b) for b in pol[1:]):
                return {**base, "nome": nome, "dentro": True, "distancia_km": 0.0}
    kx = math.cos(math.radians(lat))
    melhor, dist = None, math.inf
    for nome, poligonos in BIOMAS.items():
        for pol in poligonos:
            for anel in pol:
                for i in range(len(anel) - 1):
                    d = _dist_segmento_km(lon, lat, anel[i], anel[i + 1], kx)
                    if d < dist:
                        melhor, dist = nome, d
    if dist <= DISTANCIA_MAX_KM:
        return {**base, "nome": melhor, "dentro": False, "distancia_km": dist}
    return {**base, "nome": None, "dentro": False, "distancia_km": dist}
