# The administrator's step of a .deb update: install the package the desk verified, and nothing else.
# It runs as root through pkexec, as `sh -c <this> desk-update <package> <sha256>`: the verified
# package and its SHA-256. It copies the package into a folder of its own that only root can enter,
# checks the copy's SHA-256, and installs the copy, so nothing the person's account can change after
# the check reaches dpkg. Only its own words, and dpkg's, reach stderr.
set -u
umask 077
PATH=/usr/sbin:/usr/bin:/sbin:/bin
export PATH
package=$1 sha256=$2
fail() {
	echo "$1" >&2
	exit "$2"
}
work=$(mktemp -d /var/tmp/endue-desk-update.XXXXXX 2>/dev/null) || fail "no folder could be made for the update" 73
trap 'rm -rf -- "$work"' EXIT
[ "$(stat -c '%u %a' -- "$work")" = "$(id -u) 700" ] || fail "the update's folder is not root's alone" 73
cp -- "$package" "$work/install.deb" 2>/dev/null || fail "the update cannot be read at $package" 66
digest=$(sha256sum -- "$work/install.deb" | cut -d ' ' -f 1)
[ "$digest" = "$sha256" ] || fail "the update changed after Desk checked it" 65
dpkg -i -- "$work/install.deb"
