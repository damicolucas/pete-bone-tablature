# Ritmo a partir de uma gravação

As notas vêm do caderno; da gravação só sai **quando** cada uma acontece.

1. `npx tsx scripts/rhythm-export.ts <biblioteca> <id da música> esperado.json`
   — notas esperadas de cada seção, por voz.
2. `ffmpeg -i gravacao.mp4 -ac 1 -ar 22050 gravacao.wav`
3. `python3 scripts/ritmo/alinhar.py gravacao.wav esperado.json <voz> alinhamento.json`
   (precisa de `pip install librosa`) — acha os ataques e a altura de cada um, casa com a
   sequência do caderno (começo e fim livres, os 12 tons) e acha o pulso.
4. `npx tsx scripts/rhythm-apply.ts <biblioteca> <id> alinhamento.json <saída>`
   — encaixa na grade (colcheia; semicolcheia onde precisa), desconta a diferença fixa entre
   pulso e ataque, acha o "1" e aplica **só nos trechos provisórios** com encaixe bom.

Funciona bem com gravação de um instrumento (melhor ainda com metrônomo). Com a fanfarra
inteira tocando junto e percussão alta, a altura de cada nota não se destaca e quase nada encaixa.
