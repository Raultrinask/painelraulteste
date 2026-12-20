function processorProfile(cpu) {
  const name=String(cpu || "");
  const isX3D=/\bRyzen\b/i.test(name) && /\b\d{4}X3D\b/i.test(name);
  const isDualCCD=isX3D && /\b(?:7900|7950|9900|9950)X3D\b/i.test(name);
  return {isX3D,isDualCCD,gameBarWarning:isDualCCD?
    "Neste Ryzen X3D de dois CCDs, mantenha a Xbox Game Bar ativa para auxiliar o agendamento de jogos.":null};
}
module.exports={processorProfile};
