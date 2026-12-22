#!/bin/sh
set -eu

printf 'window.__BETESP_CONFIG__ = { API_URL: "%s" };\n' \
  "${API_URL:-http://localhost:8080}" \
  > /usr/share/nginx/html/config.js
