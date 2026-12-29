// Medianas de 3 rodadas de tests/obs-medir.cjs, gravando a tela com imagem em movimento, em 28/12/2026.
// Ao trocar a versão do OBS ou a configuração em obsLight.cjs, meça de novo. Não edite os números à mão.
export const MEASURED = {
  where: "Ryzen 7 5700X3D, 32 GB de RAM e GeForce GTX 1650, com o OBS 33.0.3 gravando a tela",
  levels: {
    leve: { image: "720p a 30 quadros", ramMb: 237, cpu: 0.5, gpu: 4.5 },
    equilibrado: { image: "720p a 60 quadros", ramMb: 235, cpu: 0.8, gpu: 8.2 },
    qualidade: { image: "1080p a 60 quadros", ramMb: 304, cpu: 0.8, gpu: 16.6 },
  },
  // OBS sem configurar, em 1080p60, com o vídeo feito pelo processador (x264).
  processor: { ramMb: 766, cpu: 4.6, gpu: 3.3 },
};
