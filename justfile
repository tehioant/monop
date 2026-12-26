# Build a standalone iPhone IPA with local Xcode signing (no install).
build:
    npm run build:ios

# Install and launch the existing standalone IPA on a connected, unlocked iPhone.
ios:
    npm run install:ios
