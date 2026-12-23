// Chamada de voz e música podem falhar com menos processador ou rede. Ficam fora do modo eficiência e do limite de envio.
const VOICE=new Set(["discord","msteams","ms-teams","teams","slack","spotify"]);
module.exports={VOICE};
