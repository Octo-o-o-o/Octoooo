#if os(iOS)
import Foundation
import ImageIO
import UniformTypeIdentifiers

enum PersonalImagePreparation {
 enum Failure:Error {case unsupported,oversized,decode,encode}
 /// Explicit import produces a new metadata-free JPEG. The resulting bytes, not the original file,
 /// are the later preview/hash/authorization subject. No network, OCR or upload occurs here.
 static func normalize(_ input:Data)throws->Data {
  guard !input.isEmpty,input.count<=16*1024*1024 else{throw Failure.oversized}
  guard let source=CGImageSourceCreateWithData(input as CFData,[kCGImageSourceShouldCache:false] as CFDictionary),CGImageSourceGetCount(source)==1,let type=CGImageSourceGetType(source),[UTType.png.identifier,UTType.jpeg.identifier].contains(type as String),let properties=CGImageSourceCopyPropertiesAtIndex(source,0,nil) as? [CFString:Any],let width=properties[kCGImagePropertyPixelWidth] as? Int,let height=properties[kCGImagePropertyPixelHeight] as? Int,width>0,height>0,width<=40000,height<=40000,width*height<=40_000_000 else{throw Failure.unsupported}
  let options:[CFString:Any]=[kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceCreateThumbnailWithTransform:true,kCGImageSourceThumbnailMaxPixelSize:1024,kCGImageSourceShouldCacheImmediately:true]
  guard let image=CGImageSourceCreateThumbnailAtIndex(source,0,options as CFDictionary) else{throw Failure.decode}
  let output=NSMutableData();guard let destination=CGImageDestinationCreateWithData(output,UTType.jpeg.identifier as CFString,1,nil) else{throw Failure.encode}
  CGImageDestinationAddImage(destination,image,[kCGImageDestinationLossyCompressionQuality:0.8] as CFDictionary)
  guard CGImageDestinationFinalize(destination),output.length>0,output.length<=512*1024 else{throw Failure.oversized}
  return output as Data
 }
}
#endif
