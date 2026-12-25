import Cocoa
import ApplicationServices
func fail(_ s:String)->Never {FileHandle.standardError.write(Data(s.utf8));exit(2)}
guard AXIsProcessTrusted() else {fail("映场所在的终端缺少辅助功能权限。请在系统设置 → 隐私与安全性 → 辅助功能中检查，或改用截图。")}
guard let app=NSRunningApplication.runningApplications(withBundleIdentifier:"com.bytedance.webcastmate.mac").first else {fail("请打开抖音直播伴侣的下播复盘页。")}
typealias Node=AXUIElement
func attr(_ n:Node,_ k:String)->CFTypeRef?{
 var v:CFTypeRef?
 AXUIElementCopyAttributeValue(n,k as CFString,&v)
 return v
}
func val(_ n:Node)->String {attr(n,"AXValue") as? String ?? ""}
func kids(_ n:Node)->[Node] {attr(n,"AXChildren") as? [Node] ?? []}
func rect(_ n:Node)->CGRect {
 var pt=CGPoint.zero,sz=CGSize.zero
 if let a=attr(n,"AXPosition"),let b=attr(n,"AXSize"),CFGetTypeID(a)==AXValueGetTypeID(),CFGetTypeID(b)==AXValueGetTypeID(){
 AXValueGetValue(a as! AXValue,.cgPoint,&pt)
 AXValueGetValue(b as! AXValue,.cgSize,&sz)
 }
 return CGRect(origin:pt,size:sz)
}
let root=AXUIElementCreateApplication(app.processIdentifier)
guard let win=(attr(root,"AXWindows") as? [Node])?.first(where:{(attr($0,"AXTitle") as? String)=="抖音直播伴侣"}) else {fail("找不到直播伴侣主窗口，请取消最小化。")}
func walk(_ n:Node,_ depth:Int=0)->[Node]{
 if depth>27{return []}
 return [n]+kids(n).prefix(100).flatMap{walk($0,depth+1)}
}
let all=walk(win)
let audience="观众进出",comments="评论人数"
guard let tab=all.first(where:{val($0)==audience}),let chat=all.first(where:{val($0)==comments && abs(rect($0).midY-rect(tab).midY)<4}),all.contains(where:{val($0)=="直播已结束"}) else {fail("请保持直播伴侣在「直播已结束」的直播回放分析页。")}
if CommandLine.arguments.contains("--check"){
 for n in all where [audience,comments].contains(val(n)) || (attr(n,"AXRole") as? String)=="AXImage" || val(n).contains("关键节点") {print(val(n).prefix(35),rect(n))}
 print(rect(win));exit(0)
}
guard let image=all.first(where:{(attr($0,"AXRole") as? String)=="AXImage" && rect($0).width>300 && abs(rect($0).minY-rect(tab).maxY)<25}),let web=all.last(where:{(attr($0,"AXRole") as? String)=="AXWebArea"}) else {fail("找不到观众进出图，请展开直播伴侣窗口。")}
let box=rect(image),original=CGEvent(source:nil)?.location
let duration=all.map{val($0)}.first(where:{$0.contains("共") && $0.contains("分钟")}) ?? ""
let minutes=Int(duration.components(separatedBy:"共").last?.components(separatedBy:"分钟").first ?? "") ?? 180
let front=NSWorkspace.shared.frontmostApplication
app.activate(options:[.activateIgnoringOtherApps])
func wait(_ n:UInt32){usleep(n*1000)}
AXUIElementPerformAction(win,"AXRaise" as CFString)
RunLoop.current.run(until:Date().addingTimeInterval(0.8))
func point(_ p:CGPoint,_ click:Bool=false) {
 guard (attr(root,"AXFrontmost") as? Bool)==true,rect(win).contains(p),rect(tab).width>0 else {fail("窗口已切换或移动，已停止读取。请将复盘页放在前台后重试。")}
 if click {
 var hit:AXUIElement?
 AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(),Float(p.x),Float(p.y),&hit)
 guard let h=hit, ([comments,audience].contains(val(h)) && abs(rect(h).midY-rect(tab).midY)<4) || ((attr(h,"AXRole") as? String)=="AXImage" && rect(h)==box) else {fail("指标标签被遮挡，请移开浮窗后重试。")}
 }
 for type in (click ? [CGEventType.mouseMoved,.leftMouseDown,.leftMouseUp] : [.mouseMoved]){
 CGEvent(mouseEventSource:nil,mouseType:type,mouseCursorPosition:p,mouseButton:.left)?.post(tap:.cghidEventTap)
 }
 wait(click ? 400 : 65)
}
func choose(_ n:Node){let r=rect(n);point(CGPoint(x:r.midX,y:r.midY),true)}
func read(_ label:String)->[String] {
 var found=Set<String>()
 let count=max(40,min(610,(minutes+5)*3))
 for j in 0...count {
 point(CGPoint(x:box.minX+box.width*(0.08+0.90*Double(j)/Double(count)),y:box.midY),false)
 let values=walk(web).map{val($0)}.joined(separator:" ").split(whereSeparator:{$0.isWhitespace}).joined(separator:" ")

 let pattern="[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9:]{8} "+label+" [0-9]+ 人"+(label=="进入人数" ? " 在线人数 [0-9]+ 人" : "")
 if let range=values.range(of:pattern,options:.regularExpression){found.insert(String(values[range]))}
 }
 return found.sorted()
}
let isChat=CommandLine.arguments.contains("--comments")
choose(isChat ? chat : tab)
RunLoop.current.run(until:Date().addingTimeInterval(0.9))
let metric=isChat ? comments : "进入人数"
point(CGPoint(x:box.midX,y:box.midY))
wait(160)
point(CGPoint(x:box.midX,y:box.minY-38))
wait(300)
choose(isChat ? chat : tab)
wait(400)
let flow=read(metric)
do {
if let p=original {CGEvent(mouseEventSource:nil,mouseType:.mouseMoved,mouseCursorPosition:p,mouseButton:.left)?.post(tap:.cghidEventTap)}
front?.activate(options:[.activateIgnoringOtherApps])
}
if flow.isEmpty {fail("未能读取图表浮层，请检查复盘页和辅助功能权限。")}
print(String(data:try! JSONSerialization.data(withJSONObject:flow),encoding:.utf8)!)
