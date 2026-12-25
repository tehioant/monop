# Build a standalone iPhone IPA with local Xcode signing (no install).
build:
    #!/usr/bin/env bash
    set -euo pipefail

    if command -v mise >/dev/null && node_dir=$(mise where "node@$(node -p 'require("./package.json").engines.node')" 2>/dev/null); then
        export PATH="$node_dir/bin:$PATH"
    fi
    npm run check:toolchain
    if [[ -z "${APPLE_TEAM_ID:-}" && -f packages/app/.env ]]; then
        APPLE_TEAM_ID=$(node -p 'require("node:util").parseEnv(require("node:fs").readFileSync("packages/app/.env", "utf8")).APPLE_TEAM_ID || ""')
    fi
    : "${APPLE_TEAM_ID:?Set APPLE_TEAM_ID in your environment or packages/app/.env}"
    export APPLE_TEAM_ID

    output="$PWD/build/ios"
    work=$(mktemp -d "${TMPDIR:-/tmp}/atlas-ios.XXXXXX")
    trap 'rm -rf "$work"' EXIT
    cp package.json package-lock.json .npmrc tsconfig.base.json "$work/"
    rsync -a --exclude=node_modules --exclude=.env\* --exclude=.expo \
        --exclude=/app/ios --exclude=/app/android --exclude=dist --exclude=build \
        packages/ "$work/packages/"

    cd "$work"
    export CI=1 EXPO_NO_TELEMETRY=1 SENTRY_DISABLE_AUTO_UPLOAD=true
    npm ci --ignore-scripts --no-audit --no-fund
    npm uninstall -w @atlas/app expo-dev-client --ignore-scripts --no-audit --no-fund
    npm exec -w @atlas/app -- expo prebuild --platform ios --no-install
    cd packages/app/ios
    pod install
    NODE_ENV=production xcodebuild -quiet -workspace Atlas.xcworkspace -scheme Atlas \
        -configuration Release -destination 'generic/platform=iOS' \
        -derivedDataPath "$work/DerivedData" DEVELOPMENT_TEAM="$APPLE_TEAM_ID" build

    app="$work/DerivedData/Build/Products/Release-iphoneos/Atlas.app"
    test -s "$app/main.jsbundle"
    test -s "$app/embedded.mobileprovision"
    codesign --verify --deep --strict "$app"
    mkdir -p "$work/Payload" "$output"
    ditto "$app" "$work/Payload/Atlas.app"
    ditto -c -k --norsrc --keepParent "$work/Payload" "$work/Atlas.ipa"
    mv "$work/Atlas.ipa" "$output/Atlas.ipa"
    printf 'Built %s/Atlas.ipa\n' "$output"
