// Opened straight from a file: browsers refuse workers from files, so the PDF and OCR workers are built from embedded copies.
(function () {
  if (!window.VD) return;
  const blob = t => URL.createObjectURL(new Blob([t], { type: 'text/javascript' }));
  window.WORKERS = {
    pdf: blob(VD.pdfw),
    tess: blob("(function(){var b=atob('" + VD.lang + "'),u=new Uint8Array(b.length);for(var i=0;i<b.length;i++)u[i]=b.charCodeAt(i);var f=self.fetch;self.fetch=function(x){return /traineddata/.test(String(x&&x.url||x))?Promise.resolve(new Response(u)):f.apply(self,arguments)};var is=self.importScripts;self.importScripts=function(){var a=[].map.call(arguments,function(u){return /tesseract-core/.test(String(u))?null:u}).filter(Boolean);return a.length?is.apply(self,a):undefined};})();\n" + VD.core + "\n;" + VD.tess),
    core: 'core'
  };
})();