// sdk must be the official, separately provided Lite Wear Engine module.
export function wearEngineTransport(sdk, phoneBundle, phoneFingerprint) {
  if (!sdk || !sdk.P2pClient || !sdk.Message || !sdk.Builder || !phoneBundle || !/^[a-fA-F0-9]{64}$/.test(phoneFingerprint)) {
    throw new Error('Official Lite SDK and exact peer signing identity required');
  }
  var client = new sdk.P2pClient();
  client.setPeerPkgName(phoneBundle);
  client.setPeerFingerPrint(phoneFingerprint);
  var active = false;
  return {
    start: function (receive) {
      active = true;
      client.registerReceiver({ onSuccess: function () {}, onFailure: function () { active = false; },
        onReceiveMessage: function (data) { if (active && typeof data === 'string') receive(data); } });
    },
    send: function (text) {
      if (!active) return;
      var builder = new sdk.Builder(); builder.setDescription(text);
      var message = new sdk.Message(); message.builder = builder;
      client.send(message, { onSuccess: function () {}, onFailure: function () { active = false; } });
    },
    stop: function () { active = false; client.unregisterReceiver({ onSuccess: function () {} }); }
  };
}
