// macOS only. The two loads share only the simulated server snapshot.
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
int main(int argc,char **argv) {
  @autoreleasepool {
    [NSApplication sharedApplication];
    NSString *html=[NSString stringWithContentsOfFile:@(argv[1]) encoding:NSUTF8StringEncoding error:nil];
    NSString *seed=@"";
    for(int pass=0;pass<2;pass++){
      WebView *view=[[WebView alloc] initWithFrame:NSMakeRect(0,0,1440,900) frameName:nil groupName:nil];
      NSWindow *win=[[NSWindow alloc] initWithContentRect:view.frame styleMask:0 backing:NSBackingStoreBuffered defer:NO];
      win.contentView=view;
      NSString *source=[html stringByReplacingOccurrencesOfString:@"/*SERVER*/" withString:seed];
      [view.mainFrame loadHTMLString:source baseURL:[NSURL fileURLWithPath:@(argv[1])]];
      NSString *result=nil;
      for(int i=0;i<100;i++){
        [[NSRunLoop currentRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.1]];
        result=[view stringByEvaluatingJavaScriptFromString:@"window.result || ''"];
        if(result.length)break;
      }
      [view close];
      if(pass==0 && [result hasPrefix:@"{"]){
        seed=[NSString stringWithFormat:@"window.seed=JSON.stringify(%@);",result];
      }else if(pass==1 && [result isEqualToString:@"PASS"]){
        puts("PASS WebKit: map, board, undo/redo, cancel, save, fresh reload");return 0;
      }else{
        fprintf(stderr,"WebKit pass %d: %s\n",pass,result.length?result.UTF8String:"timeout");return 1;
      }
    }
    return 1;
  }
}
