package il.market.shlomi.admin;
import android.app.Activity;
import android.os.Bundle;
import android.content.*;
import android.net.Uri;
import android.webkit.*;
import android.widget.*;
import android.view.*;
import android.graphics.Color;

public class Market extends Activity {
 static final String HOST="shlomi-market-il.vercel.app";
 WebView shop;
 ValueCallback<Uri[]> selection;
 @Override protected void onCreate(Bundle saved){
  super.onCreate(saved); getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
  FrameLayout frame=new FrameLayout(this);
  frame.setBackgroundColor(Color.WHITE);
  shop=new WebView(this);
  frame.addView(shop);
  ImageView splash=new ImageView(this);
  splash.setImageResource(R.drawable.logo);
  splash.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
  splash.setBackgroundColor(Color.WHITE);
  frame.addView(splash);
  frame.setOnApplyWindowInsetsListener((v,insets)->{
   v.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom()); return insets;
  });
  setContentView(frame);
  WebSettings s=shop.getSettings();
  s.setJavaScriptEnabled(true);
  s.setDomStorageEnabled(true);
  s.setAllowFileAccess(false);
  s.setAllowContentAccess(false);
  s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
  CookieManager.getInstance().setAcceptThirdPartyCookies(shop,false);
  shop.setWebChromeClient(new WebChromeClient(){
   @Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> cb,FileChooserParams params){
    if(selection!=null)selection.onReceiveValue(null);
    selection=cb;
    Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
    try{startActivityForResult(i,1);}catch(ActivityNotFoundException e){cb.onReceiveValue(null);selection=null;}
    return true;
   }
  });
  shop.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
    Uri u=request.getUrl();String scheme=u.getScheme();
    if("https".equals(scheme)&&HOST.equals(u.getHost())&&u.getPort()==-1&&"/admin".equals(u.getPath()))return false; if("https".equals(scheme))return true;
    if(request.hasGesture()&&("tel".equals(scheme)||"mailto".equals(scheme)||"https".equals(scheme))){
     try{startActivity(new Intent(Intent.ACTION_VIEW,u));}catch(ActivityNotFoundException ignored){}
    }
    return true;
   }
   @Override public void onPageFinished(WebView w,String url){splash.setVisibility(View.GONE);CookieManager.getInstance().flush();}
   @Override public void onReceivedError(WebView w,WebResourceRequest r,WebResourceError e){
    if(r.isForMainFrame()){
     splash.setVisibility(View.GONE);
     Button retry=new Button(Market.this);
     retry.setText("אין חיבור · Retry · إعادة المحاولة · Повторить");
     retry.setOnClickListener(v->{frame.removeView(retry);shop.reload();});
     frame.addView(retry);
    }
   }
  });
  shop.loadUrl("https://"+HOST+"/admin");
 }
 @Override public void onBackPressed(){
  shop.evaluateJavascript("(function(){const d=document.querySelector('dialog[open]');if(d){d.querySelector('button').click();return true}return false})()",v->{if(!"true".equals(v)){if(shop.canGoBack())shop.goBack();else finish();}});
 }
 @Override protected void onActivityResult(int req,int result,Intent data){
  super.onActivityResult(req,result,data);
  if(req==1&&selection!=null){
   Uri u=result==RESULT_OK&&data!=null?data.getData():null;
   selection.onReceiveValue(u!=null&&"content".equals(u.getScheme())?new Uri[]{u}:null);selection=null;
  }
 }
 @Override protected void onDestroy(){shop.destroy();super.onDestroy();}
}
