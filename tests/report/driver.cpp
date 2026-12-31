// Local integration driver. The browser fixture substitutes the REST layer and model providers.
#include "services/ReportClient.h"
#include "services/AppleHealthReader.h"
#include "services/AiGrounding.h"
#include "services/NightFacts.h"
#include <iostream>
#include "database/SQLiteDatabase.h"
#include "services/DailyOnlySummary.h"
#include "web/QueryService.h"
#include "model/NarrationService.h"

class StandIn final : public hms_cpap::model::ILocalModel {
public:
    bool ready() const override { return true; }
    std::string whyNotReady() const override { return ""; }
    std::optional<std::string> generate(const std::string&, const hms_cpap::model::GenerateParams&) override {
        return "Usage was recorded.";
    }
};
using namespace hms_cpap;
using J = nlohmann::json;
int main(int argc, char** argv) {
    if (argc != 2) return 1;
    J req;
    std::cin >> req;
    AppConfig cfg;
    cfg.setup_complete = true;
    if (std::filesystem::exists(argv[1]) && !AppConfig::load(argv[1], cfg)) return 2;
    auto settings = ReportClient::merge(cfg.llm, req.value("llm", J::object()));
    if (!settings) {
        std::cout << J{{"ok",false},{"error","config"}}.dump();
        return 0;
    }
    cfg.llm = *settings;
    if (req["op"] == "save" && !cfg.save(argv[1])) return 3;
    if (req["op"] == "save" || req["op"] == "get") {
        std::cout << cfg.toJson().dump();
        return 0;
    }
    if (cfg.llm.endpoint.rfind("http://127.0.0.1:",0) != 0) return 4;
    std::string error;
    ReportClient client(cfg.llm);
    if (req["op"] == "probe") {
        bool ok = client.generate("", &error, true).has_value();
        std::cout << J{{"ok",ok},{"error",error}}.dump();
        return 0;
    }
    const std::string day = "2099-07-01";
    auto db = std::make_shared<SQLiteDatabase>(std::string(argv[1]) + ".sqlite");
    if (!db->connect()) return 5;
    db->executeQuery("INSERT OR IGNORE INTO cpap_myair_records(record_date,total_usage_min,ahi,"
                     "leak_percentile,has_data) VALUES(?,390,NULL,12.4,1)",{day});
    if (req["op"] == "rows") {
        QueryService service(db, "qa");
        auto rows = service.getSummaries("daily",1,req.at("date").get<std::string>());
        db->disconnect();
        std::cout << J::parse(rows.toStyledString()).dump();
        return 0;
    }
    if (req["op"] == "template") {
        StandIn local;
        auto result = model::narrateAndStore(*db,"qa",day,local,nullptr,true);
        if (!result.written || result.how != "template" ||
            !model::narrateAndStore(*db,"qa",day,local).skipped) return 6;
    } else if (req["op"] == "builtin") {
        CPAPSession session;
        session.device_id = "qa";
        session.device_name = "CPAP";
        session.serial_number = "mock-serial";
        session.session_start = std::chrono::system_clock::from_time_t(
            *apple_health::parseHealthTime("2099-07-01T23:00:00Z"));
        session.duration_seconds = 21600;
        session.data_records = 360;
        SessionMetrics m;
        m.hypopneas = m.total_events = 6;
        m.ahi = 1;
        session.metrics = m;
        if (!db->saveSession(session)) return 7;
        db->markSessionCompleted("qa",*session.session_start);
        StandIn local;
        auto result = model::narrateAndStore(*db,"qa",day,local,nullptr,true);
        if (!result.written || result.how != "model") return 8;
    } else if (auto m = night_facts::nightMetrics(*db,"qa",day)) {
        auto facts = night_facts::renderNight(NightFacts::from(*m,nullptr));
        auto text = client.generate(facts,&error);
        if (!text || grounding::check(*text,facts,{}).unverified ||
            !db->saveSummary("qa","daily",day,day,1,m->ahi,6,100,*text,"llm")) return 9;
    } else {
        auto result = daily_only::summarize(*db,"qa",day,"{metrics}",[&](const std::string& input) {
            return client.generate(input,&error);
        },true);
        if (!result.written && error.empty()) error = result.why;
    }
    db->disconnect();
    std::cout << J{{"ok",error.empty()},{"error",error}}.dump();
}
