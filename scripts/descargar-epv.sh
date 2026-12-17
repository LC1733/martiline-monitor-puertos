#!/usr/bin/env bash
set -euo pipefail
destino="${1:?Indica el archivo temporal de destino}"
# El enlace de Planificación PDF de la página oficial apunta al servidor PLN.
curl --silent --show-error --fail --location --max-redirs 2 --proto '=https' \
  --connect-timeout 15 --max-time 45 --retry 2 --retry-delay 6 --max-filesize 10485760 \
  --write-out 'EPV · HTTP %{http_code} · %{size_download} bytes\n' \
  --output "$destino" https://pln.puertovalparaiso.cl/pln/pdf
