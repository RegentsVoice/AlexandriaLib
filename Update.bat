@echo off
pushd "%~dp0"
node scripts\update.js --interactive
popd
pause
