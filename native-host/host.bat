@echo off
set DENO_NO_UPDATE_CHECK=1
deno run --quiet --allow-run --allow-env --allow-read --allow-write --allow-net=api.github.com "%~dp0host.js"
