#!/usr/bin/env bash
# Links every chromium-headless-shell revision the projects' Playwright expects to the newest
# preinstalled one (as bench:browser --playwright-browsers=/opt/pw-browsers does).
R=/tmp/native-dom-realworld; mkdir -p $R/.playwright-browsers
src=$(ls -d /opt/pw-browsers/chromium_headless_shell-* | sort -t- -k2 -n | tail -n 1)
for f in $(find -L $R/{umbraco-ui}/node_modules -maxdepth 6 -path '*playwright-core/browsers.json' 2>/dev/null); do
  node -e 'for (const b of require(process.argv[1]).browsers) if (b.name === "chromium-headless-shell") console.log(b.revision)' $f
done | sort -u | while read rev; do ln -sfn $src $R/.playwright-browsers/chromium_headless_shell-$rev; echo "linked $rev -> $src"; done
