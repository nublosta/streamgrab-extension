@echo off
set DENO_NO_UPDATE_CHECK=1
deno run --quiet --allow-run --allow-env --allow-read --allow-write "%~dp0host.js"
