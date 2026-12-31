#!/bin/zsh
# Run at repository root after the Angular production build.
# The test makes no downloads. Supply public dependency sources under build/qa.
set -eu
qa=build/qa
parser=$qa/hms-cpapdash-parser-e3341bd0cd5fe961051c2f7980374182d1d13656
jc=$qa/jsoncpp-1.9.6
flags=(-std=c++17 '-DHMS_CPAP_VERSION="test"' -Iinclude -I$qa -I$parser/include -I$jc/include
       -DCPAPDASH_WITH_LOWENSTEIN -DCPAPDASH_WITH_SEFAM -DCPAPDASH_WITH_BMC -DCPAPDASH_WITH_PHILIPS)
sources=($jc/src/lib_json/*.cpp
         $parser/src/{VLDParser,Models,DesatDetector}.cpp
         src/services/{AppleHealthReader,NightFacts,AiGrounding,DailyOnlySummary,LiveHub}.cpp
         src/database/{SQLiteDatabase,NightWrite,AgentReads}.cpp
         src/utils/{MachineClocks,MachineZone}.cpp src/mule/PosixTz.cpp
         src/model/NarrationService.cpp src/health/Health.cpp src/web/QueryService.cpp
         tests/report/driver.cpp)
clang++ $flags $sources -Wl,-dead_strip -lsqlite3 -lcurl -o $qa/driver.bin
NODE_PATH=$PWD/$qa/node_modules node tests/report/browser.cjs
