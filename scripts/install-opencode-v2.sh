#!/bin/sh
# Install the pinned OpenCode v2 Linux binary without running npm lifecycle code.
set -eu

version=2.4.4
case "$(dpkg --print-architecture)" in
  amd64)
    platform=x64-baseline
    integrity=EdeFjxgx6zEzMdFj2Q30Xo/EpDz8C39KYltiCQahbnuo/JiUWl7ykmVHeqVtHBB4/u+W4fAvCQXYj6CBNUJcxg==
    ;;
  arm64)
    platform=arm64
    integrity=gPmiO1m5jQS7efiF8x+3PfwueW6HCS94uC1cN5VLgTjH8GsQG3C5SbVdVZFFoZ704sV8Xjhj8xT3NdHeNDiPLQ==
    ;;
  *) echo "Unsupported OpenCode v2 platform" >&2; exit 1 ;;
esac

dir=$(mktemp -d)
trap 'rm -rf -- "$dir"' EXIT HUP INT TERM
curl --fail --silent --show-error --proto '=https' --max-time 180 \
  "https://registry.npmjs.org/@opencode/cli-linux-$platform/-/cli-linux-$platform-$version.tgz" \
  --output "$dir/opencode.tgz"
actual=$(node -e 'const fs=require("node:fs"); const c=require("node:crypto"); console.log(c.createHash("sha512").update(fs.readFileSync(process.argv[1])).digest("base64"));' "$dir/opencode.tgz")
[ "$actual" = "$integrity" ] || { echo "OpenCode v2 package integrity mismatch" >&2; exit 1; }
tar -xzf "$dir/opencode.tgz" -O package/bin/opencode > "$dir/opencode"
install -m 0755 "$dir/opencode" /usr/local/bin/opencode
HOME="$dir" /usr/local/bin/opencode --version </dev/null | grep -Fx "opencode v$version"
