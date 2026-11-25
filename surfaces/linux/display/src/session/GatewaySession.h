#pragma once

#include <cstdint>

#include <QElapsedTimer>
#include <QJsonArray>
#include <QJsonObject>
#include <QNetworkAccessManager>
#include <QObject>
#include <QPointer>
#include <QString>
#include <QTimer>
#include <QVector>
#include <QWebSocket>

namespace anyvia::display {

struct SessionIdentity {
    QString device_id;
    QString label;
    QString form_factor;
    QString occasion;
    QString mobility;
    QString presentation_cap;
    QString auth_class;
};

struct UsageRow {
    QString provider;
    QString account;
    QString account_raw;
    QString window;
    QString title;
    QString metric;
    QString line;
    double value = 0;
    bool has_value = false;
    bool stale = false;
    int window_minutes = -1;
};

struct ActivityRow {
    QString id;
    QString title;
    QString body;
    QString status;
    QString source;
    QString availability;
    QString native_id;
    QString parent_native_id;
    QString created_at;
    QString observed_at;
    QString read_at;
};

enum class VoiceUi { Idle, Uploading, Recognizing, Processing, Reply, Confirm, Failed, Draft };

class GatewaySession : public QObject {
    Q_OBJECT
    friend class SpeechOutputTest;
public:
    GatewaySession(SessionIdentity identity, QString creds_file, QObject* parent = nullptr);

    ~GatewaySession() override;

    void start(const QString& endpoint);
    void request_pair();
    void cancel_pairing();
    void acknowledge_pairing();
    void clear_pair();
    void refresh_personal_inputs();
    void show_summaries(bool visible);
    void refresh_summaries();
    QJsonArray summaries() const;
    QString summary_notice() const { return summary_notice_; }

    bool select_personal_input(const QString& id);
    void leave_personal_input();
    void check_personal_receipt();
    bool begin_personal_draft();
    const QJsonArray& personal_inputs() const { return personal_inputs_; }
    bool personal_selected() const { return !personal_permission_.isEmpty(); }
    bool personal_pending() const { return !personal_original_.isEmpty(); }
    QString personal_notice() const { return personal_notice_; }
    QString personal_description() const;
    QString personal_label() const { return personal_permission_["label"].toString(); }
    QString personal_space() const { return personal_permission_["spaceId"].toString(); }
    QString personal_case() const { return personal_permission_["caseScope"].toObject()["caseId"].toString(); }
    bool personal_can_input() const;
    void refresh();
    void mark_read(const QString& id);
    void upload_voice(const QByteArray& mono_pcm, bool project = false, const QString& project_id = QString(),
                      const QString& revision = QString(), const QString& session_id = QString());
    void refresh_projects();
    void submit_project(const QString& text, const QString& project_id, const QString& revision, const QString& session_id);
    void refresh_project_queue(const QString& session_id);
    void check_project_receipt();
    void retry_project_request();
    void clear_project_result();
    bool project_request_unresolved() const { return !pending_request_.isEmpty(); }
    bool project_retry_allowed() const { return retry_allowed_ && !pending_request_body_.isEmpty(); }
    const QJsonArray& projects() const { return projects_; }
    const QJsonArray& project_sessions() const { return project_sessions_; }
    const QString& project_notice() const { return project_notice_; }
    const QString& project_queue_text() const { return project_queue_text_; }
    QString project_result_id() const { return project_result_revision_ > 0 ? active_project_request_ : QString(); }
    int project_result_revision() const { return project_result_revision_; }
    QString active_project_session() const { return active_project_session_; }
    void cancel_voice();
    void cancel_speech() { emit speech_cancelled(); }
    void set_voice_review_required(bool required) { voice_review_required_ = required; }
    void send_voice_draft();
    bool edit_voice_draft(const QString& text);
    bool begin_voice_append();
    void cancel_voice_append();
    bool voice_append_pending() const { return voice_appending_; }
    bool begin_text_draft(const QString& project_id, const QString& revision, const QString& session_id);
    void clear_personal_view();
    void confirm_voice(const QString& option);
    void show_voice_error(const QString& text);

    QString endpoint() const { return endpoint_; }
    QString status() const { return status_; }
    QString pairing_code() const { return pairing_code_; }
    QString usage_line() const { return usage_line_; }
    QString inbox_line() const { return inbox_line_; }
    QString task_line() const { return task_line_; }
    bool is_authenticated() const { return authenticated_; }
    bool pairing_in_progress() const { return running_ && !authenticated_ && (token_.isEmpty() || pairing_receipt_pending_); }
    bool pairing_completed() const { return pairing_completed_; }
    bool paired() const { return !token_.isEmpty(); }
    QString device_id() const { return identity_.device_id; }
    QString device_token() const { return token_; }
    QString conversation_id() const { return conversation_id_; }
    QString turn_id() const { return turn_id_; }
    bool daily_ok() const { return daily_ok_; }
    bool has_reply() const { return has_reply_; }
    const QVector<UsageRow>& usages() const { return usages_; }
    const QVector<ActivityRow>& activities() const { return activities_; }
    const QVector<ActivityRow>& sources() const { return sources_; }
    const QJsonObject& consumption() const { return consumption_; }
    QString voice_phase_label() const;

    VoiceUi voice_ui() const { return voice_ui_; }
    QString voice_headline() const { return voice_headline_; }
    QString voice_support() const { return voice_support_; }
    QString transcript() const { return transcript_; }
    QString reply_text() const { return reply_text_; }
    QString confirm_question() const { return confirm_question_; }
    QString confirm_target() const { return confirm_target_; }

signals:
    void changed();
    void speech_assigned(const QJsonObject& cue);
    void speech_requested(const QString& text, const QString& id);
    void speech_cancelled();
    void authenticated();

private slots:
    void on_connected();
    void on_text(const QString& text);
    void on_closed();

private:
    void send_json(const QJsonObject& object);
    void handle(const QJsonObject& object);
    void send_pair_request();
    void send_auth();
    void pull_snapshot();
    void fetch_snapshot_page(const QString& page, int index, int epoch);
    void apply_snapshot(const QJsonArray& items);
    void handle_payload(const QByteArray& raw);
    void open_connection();
    void reconnect(const QString& reason);
    void check_connection();
    void abort_http();
    void fail_voice(const QString& text);
    void finish_voice_timeout();
    void handle_audio_result(const QJsonObject& object);
    void handle_assistant_reply(const QJsonObject& object);
    void post_project_request();
    bool accept_project_receipt(const QJsonObject& object);
    void personal_request(const QJsonObject& body, bool catalog);
    void submit_personal_draft();
    bool save_personal_receipt();
    void restore_personal_receipt();
    QString personal_binding() const;
    QJsonArray personal_inputs_;
    QJsonObject personal_permission_, personal_original_, personal_boundary_;
    QString personal_notice_;
    bool personal_busy_ = false;
    bool personal_storage_error_ = false;
    QPointer<QNetworkReply> personal_http_;

    SessionIdentity identity_;
    QString creds_file_;
    QWebSocket socket_;
    QNetworkAccessManager http_;
    QJsonObject consumption_;
    QTimer summary_timer_;
    QJsonArray summary_catalog_,summary_acc_,summaries_;
    QString summary_node_,summary_notice_;
    QElapsedTimer summary_age_;
    int summary_generation_=0;
    bool summary_visible_=false,summary_pending_=false;
    void fetch_summary_part(int index,int generation);

    QTimer consumption_timer_;
    bool consumption_pending_ = false;
    void pull_consumption();
    QTimer voice_timer_;
    QTimer reconnect_timer_;
    QTimer health_timer_;
    QElapsedTimer attempt_clock_;
    QElapsedTimer ping_clock_;
    QByteArray pending_ping_;
    quint64 ping_sequence_ = 0;
    int retry_ms_ = 1000;
    bool running_ = false;
    bool authenticated_ = false;
    bool pairing_receipt_pending_ = false;
    bool pairing_completed_ = false;
    bool handshake_done_ = false;
    QString endpoint_;
    QString token_;
    QString status_ = QStringLiteral("尚未配对");
    QString pairing_code_;
    QString usage_line_ = QStringLiteral("未配对，还没有用量。");
    QString inbox_line_ = QStringLiteral("未配对，还没有事项。");
    QString task_line_ = QStringLiteral("没有进行中的任务。");
    QVector<UsageRow> usages_;
    QVector<ActivityRow> activities_;
    QVector<ActivityRow> sources_;
    bool daily_ok_ = false;
    bool has_reply_ = false;
    bool suppress_close_ = false;
    int epoch_ = 0;
    int snap_epoch_ = 0;
    QJsonArray snap_acc_;

    VoiceUi voice_ui_ = VoiceUi::Idle;
    QString voice_headline_ = QStringLiteral("想了解哪项任务？");
    QString voice_support_ = QStringLiteral("查看任务进展、未读事项和用量。");
    QString transcript_;
    QString append_base_;
    bool voice_appending_=false;
    QString reply_text_;
    QString confirm_question_;
    QString confirm_target_;
    QString conversation_id_;
    QString turn_id_;
    QString audio_id_;
    QString confirmation_id_;
    std::uint64_t voice_generation_ = 0;
    std::uint64_t personal_view_generation_ = 0;
    bool project_voice_ = false;
    bool personal_voice_ = false;
    bool voice_review_required_ = false;
    QString pending_project_id_;
    QString pending_project_revision_;
    QString pending_project_session_;
    QJsonArray projects_;
    QJsonArray project_sessions_;
    QString project_notice_;
    QString project_queue_text_;
    int project_result_revision_ = 0;
    QString active_project_session_;
    QString active_project_request_;
    QString pending_request_;
    QString pending_request_session_;
    QJsonObject pending_request_body_;
    bool request_in_flight_ = false;
    bool retry_allowed_ = false;
};

}  // namespace anyvia::display
