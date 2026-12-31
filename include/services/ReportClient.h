#pragma once

#include "utils/AppConfig.h"
#include <curl/curl.h>
#include <cctype>
#include <memory>
#include <optional>
#include <regex>

namespace hms_cpap {

// The shared agent client returns nullopt for all failures and logs upstream
// bodies. Reports need safe error codes, a bounded reply and a language check.
class ReportClient {
    using Json = nlohmann::json;
    AppConfig::Llm cfg;

    static size_t receive(char* data, size_t size, size_t count, void* context) {
        auto& out = *static_cast<std::string*>(context);
        if (size * count > 1024 * 1024 - out.size()) return 0;
        out.append(data, size * count);
        return size * count;
    }

public:
    explicit ReportClient(AppConfig::Llm value) : cfg(std::move(value)) {
        auto& url = cfg.endpoint;
        while (!url.empty() && url.back() == '/') url.pop_back();
    }

    // Partial PUT and the unsaved probe share key masking and validation.
    static std::optional<AppConfig::Llm> merge(AppConfig::Llm value, const Json& j) {
        if (!j.is_object()) return std::nullopt;
        try {
            auto provider = j.value("provider", value.provider);
            auto endpoint = j.value("endpoint", value.endpoint);
            auto key = j.value("api_key", "********");
            if (key != "********") value.api_key = key;
            else if (!value.api_key.empty() && (value.provider != provider || value.endpoint != endpoint))
                return std::nullopt;
            value.provider = provider;
            value.endpoint = endpoint;
            value.model = j.value("model", value.model);
            value.enabled = j.value("enabled", value.enabled);
            value.prompt_file = j.value("prompt_file", value.prompt_file);
            value.report_language = j.value("report_language", value.report_language);
            value.timeout_seconds = j.value("timeout_seconds", value.timeout_seconds);
            value.max_tokens = j.value("max_tokens", value.max_tokens);
            if (value.enabled && !ReportClient(value).valid()) return std::nullopt;
            return value;
        } catch (const Json::exception&) { return std::nullopt; }
    }

    bool valid() const {
        static const std::regex endpoint(R"(^https?://[^/@?#\s]+(/[^?#\s]*)?$)");
        return cfg.endpoint.size() <= 2048 && cfg.model.size() <= 256 &&
            cfg.endpoint.find('\0') == std::string::npos && cfg.api_key.find('\0') == std::string::npos &&
            std::regex_match(cfg.endpoint, endpoint) &&
            cfg.endpoint.find('\\') == std::string::npos &&
            cfg.model.find_first_not_of(" \t") != std::string::npos &&
            cfg.model.find_first_of("\r\n?#") == std::string::npos &&
            cfg.api_key.find_first_of("\r\n") == std::string::npos &&
            (cfg.provider == "openai" || cfg.provider == "ollama" ||
             cfg.provider == "anthropic" || cfg.provider == "gemini") &&
            (cfg.report_language == "zh-CN" || cfg.report_language == "en") &&
            cfg.max_tokens > 0 && cfg.max_tokens <= 65536 &&
            cfg.timeout_seconds >= 1 && cfg.timeout_seconds <= 300;
    }

    std::optional<std::string> generate(std::string prompt, std::string* error = nullptr,
                                        bool probe = false) const {
        auto fail = [&](std::string code) -> std::optional<std::string> {
            if (error) *error = std::move(code);
            return std::nullopt;
        };
        if (!valid()) return fail("config");
        const bool noAhi = prompt.find("AHI: not available") != std::string::npos &&
                           prompt.find("Night-by-night:") == std::string::npos;
        const bool zh = cfg.report_language == "zh-CN";
        if (probe) {
            prompt = zh ? "请只回复：模型连接成功" : "Reply only with Model connected";
        } else {
            prompt += "\nMandatory: Only describe recorded observations. Missing is unknown, never zero. "
                      "No diagnosis or instructions to change therapy, pressure, mode or settings. "
                      "Report limitations. No HTML. ";
            prompt += zh ?
                "仅用简体中文作答，所有标题和正文都用中文。按数据说明使用时长、残余呼吸暂停低通气指数（AHI）、事件类型、"
                "漏气率、治疗压力及血氧饱和度。区分阻塞性、中枢性及未分类呼吸暂停与低通气，"
                "区分每小时指数和次数、中位数和第95百分位数。缺失项写未记录，不能推算。"
                "不得把气道开放性呼吸暂停直接归为中枢性事件。仅有每日汇总时说明局限，不推断波形或睡眠分期。不得诊断或指导调参，治疗问题请咨询医生。"
                : "Write in English.";
        }
        const auto& provider = cfg.provider;
        auto url = cfg.endpoint;
        const auto ends = [&](const std::string& tail) {
            return url.size() >= tail.size() && url.compare(url.size()-tail.size(), tail.size(), tail) == 0;
        };
        Json body;
        curl_slist* headers = nullptr;
        auto header = [&](const std::string& h) { headers = curl_slist_append(headers, h.c_str()); };
        header("Content-Type: application/json");
        if (provider == "ollama") {
            if (!ends("/api/generate")) url += ends("/api") ? "/generate" : "/api/generate";
            body = {{"model",cfg.model},{"prompt",prompt},{"stream",false},{"keep_alive",0},
                    {"options",{{"num_predict",cfg.max_tokens},{"temperature",0.2}}}};
        } else if (provider == "gemini") {
            if (!ends("/v1beta")) url += "/v1beta";
            url += "/models/" + cfg.model + ":generateContent";
            header("x-goog-api-key: " + cfg.api_key);
            body = {{"contents", {{{"parts", {{{"text", prompt}}}}}}},
                    {"generationConfig", {{"maxOutputTokens",cfg.max_tokens}}}};
        } else {
            body = {{"model",cfg.model},{"messages",{{{"role","user"},{"content",prompt}}}}};
            if (provider == "anthropic") {
                if (!ends("/v1/messages")) url += ends("/v1") ? "/messages" : "/v1/messages";
                header("anthropic-version: 2023-06-01");
                header("x-api-key: " + cfg.api_key);
                body["max_tokens"] = cfg.max_tokens;
            } else {
                if (!ends("/chat/completions")) {
                    if (!ends("/v1") && !ends("/v4") && !ends("/v2")) url += "/v1";
                    url += "/chat/completions";
                }
                body[url.find("://api.openai.com/") != std::string::npos ?
                     "max_completion_tokens" : "max_tokens"] = cfg.max_tokens;
            }
        }
        if (!cfg.api_key.empty() && (provider == "ollama" || provider == "openai"))
            header("Authorization: Bearer " + cfg.api_key);
        std::unique_ptr<curl_slist, decltype(&curl_slist_free_all)> list(headers, curl_slist_free_all);
        std::unique_ptr<CURL, decltype(&curl_easy_cleanup)> handle(curl_easy_init(), curl_easy_cleanup);
        auto* c = handle.get();
        if (!c) return fail("network");
        std::string response;
        const auto payload = body.dump(-1, ' ', false, Json::error_handler_t::replace);
        curl_easy_setopt(c, CURLOPT_URL, url.c_str());
        curl_easy_setopt(c, CURLOPT_HTTPHEADER, headers);
        curl_easy_setopt(c, CURLOPT_POSTFIELDS, payload.c_str());
        curl_easy_setopt(c, CURLOPT_WRITEFUNCTION, receive);
        curl_easy_setopt(c, CURLOPT_WRITEDATA, &response);
        curl_easy_setopt(c, CURLOPT_NOSIGNAL, 1L);
        curl_easy_setopt(c, CURLOPT_CONNECTTIMEOUT, 10L);
        curl_easy_setopt(c, CURLOPT_TIMEOUT, static_cast<long>(cfg.timeout_seconds));
        const auto res = curl_easy_perform(c);
        if (res == CURLE_OPERATION_TIMEDOUT) return fail("timeout");
        if (res != CURLE_OK) return fail("network");
        long status = 0;
        curl_easy_getinfo(c, CURLINFO_RESPONSE_CODE, &status);
        if (status < 200 || status >= 300) return fail("HTTP " + std::to_string(status));
        try {
            auto j = Json::parse(response);
            std::string text;
            if (provider == "ollama") {
                if (j.value("done_reason","") == "length") return fail("truncated");
                text = j.at("response").get<std::string>();
            } else if (provider == "gemini") {
                auto& item = j.at("candidates").at(0);
                if (item.value("finishReason","") == "MAX_TOKENS") return fail("truncated");
                text = item.at("content").at("parts").at(0).at("text").get<std::string>();
            } else if (provider == "anthropic") {
                if (j.value("stop_reason","") == "max_tokens") return fail("truncated");
                for (const auto& part : j.at("content"))
                    if (part.value("type","text") == "text") text += part.at("text").get<std::string>();
            } else {
                auto& item = j.at("choices").at(0);
                if (item.value("finish_reason","") == "length") return fail("truncated");
                text = item.at("message").at("content").get<std::string>();
            }
            if (auto pos = text.rfind("</think>"); pos != std::string::npos) text.erase(0,pos+8);
            if (text.find_first_not_of(" \r\n\t") == std::string::npos ||
                text.find("<think>") != std::string::npos) return fail("invalid");
            // Parsed JSON is UTF-8. Count CJK unified ideographs, excluding
            // punctuation. This catches English-only and token Chinese replies.
            if (zh) {
                int han = 0, latin = 0;
                for (size_t i = 0; i < text.size(); ++i) {
                    const unsigned char c = text[i];
                    if (c < 128 && std::isalpha(c)) ++latin;
                    if (c >= 0xe4 && c <= 0xe9 && i + 2 < text.size() &&
                        (c != 0xe4 || static_cast<unsigned char>(text[i+1]) >= 0xb8)) ++han;
                }
                if (han < 3 || latin > 4 * han) return fail("language");
            }
            // Grounding checks the set of numbers. A missing AHI must not
            // borrow a number (including zero) from an unrelated measurement.
            static const std::regex inventedAhi(
                R"((AHI|呼吸暂停低通气指数)\s*(?:为|是|约|等于|was|is|=|:|：)?\s*[0-9])", std::regex::icase);
            if (noAhi && std::regex_search(text, inventedAhi)) return fail("unverified");
            static const std::regex unsafe(
                R"((加压|减压至|提高|降低|上调|下调|调整|调高|调低|增加|减小|设置|调至|调到|更改|切换到).{0,36}(压力|气压|EPAP|IPAP|EPR|cmH|厘米水柱|治疗模式)|(压力|EPAP|IPAP|EPR).{0,24}(调至|调到|设为|调为|调高|调低|改为|提高至|降低至)|(increase|decrease|raise|lower|set|adjust).{0,30}(pressure|epap|ipap|cmh2o))",
                std::regex::icase);
            if (std::regex_search(text, unsafe)) return fail("unsafe");
            return text;
        } catch (const Json::exception&) { return fail("invalid"); }
    }
};
} // namespace hms_cpap
