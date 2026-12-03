# The packer (demo/scripts/build-vm.mjs, between machines 1 and 2): Debian, whose mkfs.erofs has zstd (Alpine's
# has not, and zstd is the compression this kernel reads: lzma and deflate it refuses). /mnt/stage/root.tar (the
# system's root) to /mnt/out/root.erofs, labelled kwroot.
set -eu
t() { echo "== $(date +%T) $*"; }
if [ -f /mnt/stage/extra-ca.crt ]; then cat /mnt/stage/extra-ca.crt >> /etc/ssl/certs/ca-certificates.crt; fi
export DEBIAN_FRONTEND=noninteractive
command -v mkfs.erofs >/dev/null || {
  t apt
  apt-get update -q >/dev/null
  apt-get install -y -q --no-install-recommends erofs-utils >/tmp/apt.log 2>&1 || { tail -20 /tmp/apt.log; exit 1; }
}
t unpack
rm -rf /data/root && mkdir /data/root
tar -C /data/root --numeric-owner -xpf /mnt/stage/root.tar
t mkfs.erofs
rm -f /mnt/out/root.erofs
mkfs.erofs -zzstd -C65536 -L kwroot /mnt/out/root.erofs /data/root >/dev/null
rm -rf /data/root
du -m /mnt/out/root.erofs | cut -f1 | sed 's/$/ MiB image/'
