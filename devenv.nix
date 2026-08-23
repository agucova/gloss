{ pkgs, lib, config, ... }:

{
  dotenv.enable = true;

  # Core packages for development
  packages = with pkgs; [
    bun
    nodejs_22
    jujutsu
    git
    jq
  ];

  # NOTE: do NOT set NODE_ENV here. Devenv injects this into the shell, and
  # Vite picks up `process.env.NODE_ENV` ahead of its own mode detection —
  # `NODE_ENV=development` would make `vite build` produce a dev bundle and
  # leak dev-only UI (e.g. the /login impersonation panel) into production.
  #
  # Client env is not set here either. Every VITE_ variable comes from the
  # repo-root `.env` (development) and `.env.production` (release builds); a
  # shell-exported copy would shadow those depending on how a command was
  # launched, which is exactly the ambiguity that shipped a dev-backed
  # production bundle.

  # Scripts for common tasks
  scripts = {
    dev.exec = ''
      echo "Starting Gloss (convex dev + web :3001 + extension HMR :5555)..."
      echo "Extension output: apps/extension/.output/chrome-mv3-dev"
      echo ""
      bun run dev
    '';

    dev-web.exec = ''
      echo "Starting Gloss (convex dev + web :3001)..."
      bun run dev:web
    '';

    dev-firefox.exec = ''
      echo "Starting Gloss extension for Firefox..."
      bun run dev:ext:firefox
    '';

    build-ext.exec = ''
      echo "Building browser extension..."
      bun run build:ext
      echo "Output: apps/extension/.output/chrome-mv3"
    '';

    zip-ext.exec = ''
      echo "Packaging browser extension for Chrome Web Store..."
      bun run zip:ext
    '';

    seed.exec = ''
      echo "Seeding the linked Convex dev deployment..."
      echo "(Requires ALLOW_DEV_MINT=true on the deployment.)"
      bun run convex:seed
    '';

    setup.exec = ''
      echo "Installing dependencies..."
      bun install
      echo ""
      echo "Linking a Convex dev deployment (writes .env.local)..."
      bunx convex dev --once
      echo ""
      echo "Next: copy .env.example to .env and fill in VITE_CONVEX_URL /"
      echo "VITE_CONVEX_SITE_URL from .env.local, then run 'seed' and 'dev'."
    '';
  };

  # Shell hook runs on entering the devenv shell
  enterShell = ''
    echo ""
    echo "Gloss Development Environment"
    echo "=============================="
    echo ""
    echo "First time?"
    echo "  1. setup    # Install deps + link a Convex dev deployment"
    echo "  2. seed     # Populate the deployment with sample data"
    echo "  3. dev      # Convex watcher + web + extension"
    echo ""
    echo "Commands:"
    echo "  dev         - Convex watcher + web + extension"
    echo "  dev-web     - Convex watcher + web only"
    echo "  dev-firefox - Extension in Firefox"
    echo "  build-ext   - Build extension for production"
    echo "  zip-ext     - Package extension for store upload"
    echo "  seed        - Reseed the Convex dev deployment"
    echo ""
  '';
}
