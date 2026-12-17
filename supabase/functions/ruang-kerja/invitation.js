export async function deliverInvitation({email,appUrl,explicit,invite,recover}){
  let redirectTo;
  try {
    const site=new URL(appUrl);
    const local=['localhost','127.0.0.1'].includes(site.hostname);
    if(site.protocol!=='https:' && !(local && site.protocol==='http:'))throw Error();
    redirectTo=new URL('undangan.html',site.origin).href;
  } catch {
    return 'Atur RK_APP_URL pada Edge Function, lalu pilih Kirim undangan.';
  }

  try {
    let {error}=await invite(email,redirectTo);
    if(!error)return 'Undangan telah dikirim ke '+email+'.';
    if(['email_exists','user_already_exists'].includes(error.code)){
      if(!explicit)return 'Email ini sudah memiliki akun. Untuk mengirim tautan password, pilih Kirim undangan.';
      ({error}=await recover(email,redirectTo));
      if(!error)return 'Tautan untuk mengatur password telah diminta untuk '+email+'.';
    }
    if(error.status===429)return 'Batas kirim email tercapai. Coba Kirim undangan lagi nanti.';
    return 'Pengiriman email gagal. Periksa SMTP dan Auth Logs di Supabase, lalu pilih Kirim undangan.';
  } catch {
    return 'Pengiriman belum dapat dipastikan. Periksa Auth Logs sebelum mencoba lagi.';
  }
}
