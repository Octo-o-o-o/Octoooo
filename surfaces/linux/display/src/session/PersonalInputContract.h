#pragma once
#include <QDateTime>
#include <QJsonArray>
#include <QJsonObject>
#include <QRegularExpression>
#include <QSet>
#include <cmath>

namespace anyvia::display::personal_input {
inline bool integer(const QJsonValue& v, double minimum = 0) {
    return v.isDouble() && std::isfinite(v.toDouble()) && v.toDouble() >= minimum &&
        v.toDouble() <= 9007199254740991.0 && std::floor(v.toDouble()) == v.toDouble();
}
inline bool text(const QJsonValue& v, int maximum = 200) {
    return v.isString() && !v.toString().isEmpty() && v.toString().toUtf8().size() <= maximum;
}
inline bool uuid(const QJsonValue& v) {
    static const QRegularExpression pattern(QStringLiteral("^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$"));
    return v.isString() && pattern.match(v.toString()).hasMatch();
}
inline bool boundary(const QJsonObject& o) {
    return text(o["nodeId"]) && integer(o["authorityEpoch"], 1) && integer(o["vaultGeneration"], 1) && integer(o["restrictionSequence"]);
}
inline bool permission(const QJsonObject& o, qint64 now = QDateTime::currentMSecsSinceEpoch()) {
    const auto target=o["target"].toObject(), scope=o["caseScope"].toObject(), cost=o["perSubmission"].toObject();
    if (!uuid(o["id"]) || !integer(o["revision"],1) || !text(o["label"],256) || !text(o["spaceId"]) ||
        !boundary(o["expected"].toObject()) || !text(target["hostId"]) || !uuid(target["connectionId"]) ||
        !integer(target["connectionRevision"],1) || !integer(target["connectionEpoch"],1) ||
        !QStringList{"claude","opencode"}.contains(target["provider"].toString()) ||
        !uuid(scope["caseId"]) || !integer(scope["caseRevision"],1) || !integer(scope["controlGeneration"]) ||
        !integer(scope["hardConstraintsRevision"]) || !integer(o["expiresAt"],1) || o["expiresAt"].toDouble() <= now ||
        !integer(o["maxSubmissions"],1) || o["maxSubmissions"].toDouble()>32 || cost["maxRequests"] != QJsonValue(1)) return false;
    if (o.contains("allowedParts")) {
        const auto parts=o["allowedParts"].toArray(); QSet<QString> seen;
        if (!o["allowedParts"].isArray() || parts.isEmpty() || parts.size()>3) return false;
        for (const auto& part:parts) {
            const auto s=part.toString();
            if (!QStringList{"text","transcript","image"}.contains(s) || seen.contains(s)) return false;
            seen.insert(s);
        }
        if (!seen.contains("text")) return false;
    }
    const auto model=target["modelTarget"];
    if (model.isUndefined() || model.isNull()) return cost["costUnit"]==QJsonValue("prompt-request") && cost["maxCostMicros"]==QJsonValue(1000000);
    const auto m=model.toObject(), b=m["billing"].toObject();
    static const QRegularExpression digest(QStringLiteral("^[a-f0-9]{64}$"));
    return model.isObject() && target["provider"]==QJsonValue("opencode") && m["kind"]==QJsonValue("anthropic_messages_v1") &&
        m["providerId"]==QJsonValue("anthropic") && m["modelId"]==QJsonValue("claude-haiku-4-5-20251001") &&
        m["variant"]==QJsonValue("default") && m["origin"]==QJsonValue("https://api.anthropic.com") && m["path"]==QJsonValue("/v1/messages") &&
        text(m["recipientId"],128) && digest.match(m["credentialReferenceDigest"].toString()).hasMatch() && m["accountEvidence"]==QJsonValue("not_verified") &&
        b["kind"]==QJsonValue("api_usd") && text(b["priceVersion"]) && integer(b["expiresAt"],1) && b["expiresAt"].toDouble()>now &&
        b["maxRequests"]==QJsonValue(1) && b["maxInputTokens"]==QJsonValue(200000) && integer(b["maxOutputTokens"],1) && b["maxOutputTokens"].toDouble()<=64000 &&
        b["maxCostMicros"].toDouble()==400000+5*b["maxOutputTokens"].toDouble() && cost["costUnit"]==QJsonValue("USD-micro") && cost["maxCostMicros"]==b["maxCostMicros"];
}
inline bool receipt(const QJsonObject& value, const QJsonObject& original) {
    return value["version"]==QJsonValue(1) && uuid(value["requestId"]) && value["requestId"]==original["requestId"] &&
        value["submissionId"]==original["id"] && value["permissionId"]==original["permissionId"] &&
        (value["dispatchId"].isNull() || value["dispatchId"]==original["id"]) && value["execution"]==QJsonValue("not_attested") &&
        QStringList{"prepared","pending","admitted","acknowledged","unknown","cancelled","failed"}.contains(value["state"].toString());
}
} // namespace anyvia::display::personal_input
