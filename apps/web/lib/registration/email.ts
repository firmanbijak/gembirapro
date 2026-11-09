// Format only. A valid-looking address is never proof of Email ownership.
export function registrationEmailWarning(value:string):string {
  const at=value.lastIndexOf('@'),local=value.slice(0,at),domain=value.slice(at+1);
  const valid=value.length<=254&&at>0&&local.length<=64
    && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)
    && !local.startsWith('.')&&!local.endsWith('.')&&!local.includes('..')
    && /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,63}$/.test(domain)
    && domain.split('.').every(label=>label.length<=63);
  return valid?'':'Masukkan Email yang valid, misalnya nama@gmail.com.';
}
