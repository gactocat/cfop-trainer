#!/bin/bash
# Keeps what runs on this machine of GitHub's, an emulator above all, from PostHog, and tells
# whether anything tried (docs/android.md, Its error reports):
#   scripts/no-posthog.sh block    before the emulator starts
#   scripts/no-posthog.sh proven   once it runs: a name it asks for is stopped and counted
#   scripts/no-posthog.sh none     at the end: fails when anything tried
# A look-up of a name, or the start of a TLS connection, with "posthog" in it is refused.
set -euo pipefail
CHAIN=NO_POSTHOG
count() { for tables in iptables ip6tables; do sudo "$tables" -nvxL "$CHAIN" | awk '$3 == "REJECT" { sum += $1 } END { print sum + 0 }'; done | paste -sd+ | bc; }
case "$1" in
  block)
    for tables in iptables ip6tables; do
      sudo "$tables" -N "$CHAIN"
      sudo "$tables" -A "$CHAIN" -j REJECT
      sudo "$tables" -I OUTPUT -p udp --dport 53 -m string --algo bm --icase --string posthog -j "$CHAIN"
      for port in 53 443; do sudo "$tables" -I OUTPUT -p tcp --dport "$port" -m string --algo bm --icase --string posthog -j "$CHAIN"; done
    done ;;
  proven)
    # No such host anywhere (.invalid), so nothing is asked of PostHog should this fail.
    timeout 30 adb shell 'ping -c 1 -W 2 us.i.posthog.invalid' || true
    [ "$(count)" -gt 0 ] || { echo '::error::A look-up of the emulator was not seen: nothing would keep it from PostHog'; exit 1; }
    for tables in iptables ip6tables; do sudo "$tables" -Z "$CHAIN"; done
    echo 'The emulator is kept from PostHog' ;;
  none)
    tried=$(count)
    [ "$tried" = 0 ] || { echo "::error::The app tried to reach PostHog ($tried packets): an error of the app's, or more than it may send"; exit 1; }
    echo 'Nothing tried to reach PostHog' ;;
  *) echo "block, proven or none, not $1"; exit 2 ;;
esac
