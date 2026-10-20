set -eu
root="$HOME/WorkSpace/Anyvia-reconcile-native-20261020-c7f2"
cd "$root"
tar -xzf native-source.tar.gz
mkdir -p evidence/status-final
python3 verify-native-source.py status-before >evidence/status-final/source-before.log
python3 firmware/tab5/tests/test_device_status.py >evidence/status-final/sampler.log 2>&1
cmake="$HOME/.espressif/tools/cmake/3.30.2/CMake.app/Contents/bin/cmake"
"$cmake" -S firmware/tab5/tests/ui -B evidence/status-ui-final -DLVGL_SOURCE="$root/firmware/tab5/managed_components/lvgl__lvgl" >evidence/status-final/build.log 2>&1
"$cmake" --build evidence/status-ui-final -j8 >>evidence/status-final/build.log 2>&1
./evidence/status-ui-final/tab5-capture evidence/status-final >evidence/status-final/render.log 2>&1
./evidence/status-ui-final/tab5-capture evidence/status-final cold-start >>evidence/status-final/render.log 2>&1
python3 -m unittest discover -s firmware/tab5/tests -p 'test_*.py' >evidence/status-final/source-tests.log 2>&1
# Copy dependency sources into this task, never use another task's build output.
cp -R "$HOME/WorkSpace/Anyvia-battery-status-20261020/source/firmware/tab5/managed_components/." firmware/tab5/managed_components/
export IDF_PYTHON_ENV_PATH="$HOME/.espressif/python_env/idf5.5_py3.12_env"
source "$HOME/.espressif/esp-idf-v5.5.5/export.sh" >evidence/status-final/idf-env.log 2>&1
cd firmware/tab5
idf.py -B "$root/evidence/firmware-status-final" -D "SDKCONFIG=$root/evidence/status-final/sdkconfig" -D "SDKCONFIG_DEFAULTS=$root/firmware/tab5/sdkconfig.defaults;$root/firmware/tab5/sdkconfig.stage2" -D PROJECT_VER=convergence-20261020 build >"$root/evidence/status-final/firmware-build.log" 2>&1
cd "$root"
shasum -a 256 evidence/firmware-status-final/octoooo_tab5.bin >evidence/status-final/binary.sha256
python3 verify-native-source.py status-after >evidence/status-final/source-after.log
printf 'PASS: source binding, sampler, complete display frames with avatar, source regressions and full isolated ESP-IDF build\n'
