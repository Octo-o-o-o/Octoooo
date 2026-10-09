import Foundation

// Two anonymous Foundation Pipes, owned by one app-created Process. No endpoint is discoverable/connectable.
final class DesktopLocalUnlockBroker {
    private let requests=Pipe(), responses=Pipe()
    private let queue=DispatchQueue(label:"com.anyvia.local-unlock.broker")
    private let session=UUID().uuidString.lowercased()
    private let perform: (Data,@escaping(Result<Data,Error>)->Void)->Void
    private var bytes=Data(), closed=false, busy=false, nodeID:String?
    private weak var child:Process?
    init(helper:LocalUnlockHelperClient) { perform=helper.perform }
    #if ANYVIA_BROKER_TEST
    init(syntheticHandler:@escaping(Data,@escaping(Result<Data,Error>)->Void)->Void) { perform=syntheticHandler }
    #endif
    func configure(_ child:Process) {
        self.child=child; child.standardInput=responses; child.standardOutput=requests
        requests.fileHandleForReading.readabilityHandler={ [weak self] handle in
            let data=handle.availableData
            self?.queue.async { [weak self] in self?.receive(data) }
        }
    }
    func started() { queue.async { self.send(["version":1,"type":"hello","session":self.session]) } }
    func close() { queue.async { self.shutdown() } }
    private func shutdown() {
        if closed{return};closed=true;bytes.resetBytes(in:0..<bytes.count);bytes.removeAll()
        requests.fileHandleForReading.readabilityHandler=nil
        try? requests.fileHandleForReading.close();try? responses.fileHandleForWriting.close()
    }
    private func send(_ object:[String:Any]) {
        guard !closed,let data=try? JSONSerialization.data(withJSONObject:object),data.count<2048 else { shutdown();return }
        do {try responses.fileHandleForWriting.write(contentsOf:data+Data([10]))}catch{shutdown()}
    }
    private func receive(_ data:Data) {
        guard !closed,child?.isRunning==true,!data.isEmpty,bytes.count+data.count<=8192 else {shutdown();return}
        bytes.append(data)
        while let end=bytes.firstIndex(of:10) {
            let frame=bytes.prefix(upTo:end);bytes.removeSubrange(...end)
            guard let message=(try? JSONSerialization.jsonObject(with:frame)) as? [String:Any],
                  message.count==5,message["version"] as? Int==1,message["type"] as? String=="request",message["session"] as? String==session,
                  let id=message["id"] as? String,UUID(uuidString:id) != nil,
                  let value=message["value"] as? [String:Any],let node=value["nodeId"] as? String,UUID(uuidString:node) != nil,
                  value["ownerId"] as? String=="owner",let registration=value["registrationId"] as? String,UUID(uuidString:registration) != nil,
                  let operation=value["operation"] as? String,["store","load","remove"].contains(operation),value["version"] as? Int==1 else {shutdown();return}
            // Own trusted Gateway is pinned to one logical node for this process lifetime.
            if let bound=nodeID,bound != node {shutdown();return};nodeID=node
            if busy {send(["version":1,"type":"result","session":session,"id":id,"result":["version":1,"state":"unavailable","osStatus":-25291]]);continue}
            let expected:Set<String>=operation=="store" ? ["version","operation","nodeId","ownerId","registrationId","key"] : ["version","operation","nodeId","ownerId","registrationId"]
            guard Set(value.keys)==expected,let request=try? JSONSerialization.data(withJSONObject:value),request.count<=4096 else {shutdown();return}
            busy=true
            perform(request) { [weak self] result in
                guard let self else{return};self.queue.async {
                    self.busy=false
                    guard !self.closed,self.child?.isRunning==true else{return}
                    switch result {
                    case .success(let response):
                        guard response.count<=1024,let value=(try? JSONSerialization.jsonObject(with:response)) as? [String:Any] else {self.shutdown();return}
                        self.send(["version":1,"type":"result","session":self.session,"id":id,"result":value])
                    case .failure:
                        self.send(["version":1,"type":"result","session":self.session,"id":id,"result":["version":1,"state":"unavailable","osStatus":-25291]])
                    }
                }
            }
        }
    }
}
