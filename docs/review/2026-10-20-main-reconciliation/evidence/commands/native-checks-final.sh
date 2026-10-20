set -u
root="$HOME/WorkSpace/Anyvia-reconcile-native-20261020-c7f2"
cd "$root" || exit 1
tar -xzf native-source.tar.gz || exit 1
python3 verify-native-source.py before || exit 1
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
export ANDROID_HOME="$HOME/Library/Android/sdk"
export DEVECO_SDK_HOME=/Applications/DevEco-Studio.app/Contents/sdk
export OHOS_BASE_SDK_HOME="$DEVECO_SDK_HOME/default/openharmony"
export PATH="/Applications/DevEco-Studio.app/Contents/tools/node/bin:/Applications/DevEco-Studio.app/Contents/tools/ohpm/bin:$PATH"
: > evidence/results-final.tsv
run_suite() { name="$1"; shift; "$@" >"evidence/$name-final.log" 2>&1; printf '%s\t%s\n' "$name" "$?" >> evidence/results-final.tsv; }
run_suite swift sh -c 'cd surfaces/mobile/apple && swift test --parallel'
run_suite android sh -c 'cd surfaces/mobile/android && sh gradlew --no-daemon :core:testDebugUnitTest :app:assembleDebug'
run_suite harmony sh -c 'cd surfaces/mobile/harmonyos && node /Applications/DevEco-Studio.app/Contents/tools/hvigor/bin/hvigorw.js --mode module -p product=default -p buildMode=debug assembleHap --no-daemon'
run_suite tab5-source python3 -m unittest discover -s firmware/tab5/tests -p 'test_*.py'
run_suite tab5-ambient sh -c 'cmake_bin="$HOME/.espressif/tools/cmake/3.30.2/CMake.app/Contents/bin/cmake"; "$cmake_bin" --build evidence/tab5-ambient -j4 && ./evidence/tab5-ambient/ambient-test evidence/tab5-ambient-final.ppm'
run_suite linux-display /Applications/Docker.app/Contents/Resources/bin/docker run --rm --network anyvia-convergence-20261020-c7f2 --mount "type=bind,source=$root,target=/repo,readonly" --mount "type=bind,source=$root/evidence,target=/evidence" anyvia-linux-display-tests:convergence-20261020-c7f2
python3 verify-native-source.py after || exit 1
cat evidence/results-final.tsv
awk -F '\t' '$2 != "0" { failed=1 } END { exit failed }' evidence/results-final.tsv
