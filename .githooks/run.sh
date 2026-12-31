# Acha o node também quando o commit parte da interface do editor (sem o nvm no PATH).
if ! command -v node >/dev/null 2>&1; then
  [ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null
fi
if ! command -v node >/dev/null 2>&1; then
  echo "[hooks] node não encontrado. Rode o comando num terminal com o node ativo." >&2
  exit 1
fi
