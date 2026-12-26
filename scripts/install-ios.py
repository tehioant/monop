#!/usr/bin/env python3
import json
import plistlib
import subprocess
import sys
import tempfile
from pathlib import Path

def run(step, *args):
    result = subprocess.run(args, capture_output=True)
    if result.returncode:
        if b"locked" in result.stderr.lower():
            sys.exit(f"{step} failed: unlock your iPhone.")
        sys.exit(f"{step} failed (exit {result.returncode}).")
    return result.stdout

ipa = Path("build/ios/Atlas.ipa")
if not ipa.is_file():
    sys.exit(f"Missing {ipa}. Run `npm run build:ios` or `just build` first.")

with tempfile.TemporaryDirectory(prefix="atlas-install-") as tmp:
    run("IPA extraction", "ditto", "-x", "-k", ipa, tmp)
    app = Path(tmp) / "Payload/Atlas.app"
    run("Signature verification", "codesign", "--verify", "--deep", "--strict", app)
    bundle = plistlib.loads((app / "Info.plist").read_bytes())["CFBundleIdentifier"]
    profile = plistlib.loads(run("Profile check", "security", "cms", "-D", "-i", app / "embedded.mobileprovision"))
    devices = json.loads(run("Device discovery", "xcrun", "devicectl", "list", "devices", "--json-output", "-"))
    phones = [
        device["identifier"] for device in devices["result"]["devices"]
        if device["hardwareProperties"].get("productType", "").startswith("iPhone")
        and device["connectionProperties"].get("tunnelState") == "connected"
        and device["connectionProperties"].get("transportType") != "sameMachine"
        and device["hardwareProperties"].get("udid") in profile.get("ProvisionedDevices", [])
    ]
    if len(phones) != 1:
        sys.exit(f"Found {len(phones)} eligible iPhones. Connect and unlock exactly one iPhone covered by this build's signing profile.")

    print("Installing Atlas on iPhone…", flush=True)
    run("Install", "xcrun", "devicectl", "device", "install", "app", "--device", phones[0], app)
    run("Launch", "xcrun", "devicectl", "device", "process", "launch", "--device", phones[0], "--terminate-existing", bundle)
    print("Launched Atlas.")
