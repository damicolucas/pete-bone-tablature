/** MusicXML pequeno escrito à mão: trompete em Si♭ + trombone, anacruse, repetição com casas, troca de fórmula, ligadura e acorde. */
const n = (step: string, oct: number, dur: number, type: string, extra = '') =>
  `<note><pitch><step>${step}</step><octave>${oct}</octave></pitch><duration>${dur}</duration><voice>1</voice><type>${type}</type>${extra}</note>`;
const rest = (dur: number) => `<note><rest/><duration>${dur}</duration><voice>1</voice></note>`;
const chord = (step: string, oct: number, dur: number) => `<note><chord/><pitch><step>${step}</step><octave>${oct}</octave></pitch><duration>${dur}</duration><voice>1</voice></note>`;
const tieStart = '<tie type="start"/>';
const tieStop = '<tie type="stop"/>';

function part(id: string, transpose: string, m: string[]) {
  return `<part id="${id}">
  <measure number="0" implicit="yes"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time>${transpose}</attributes>${m[0]}</measure>
  <measure number="1"><barline location="left"><repeat direction="forward"/></barline>
    <direction><direction-type><rehearsal>A</rehearsal></direction-type><sound tempo="120"/></direction>${m[1]}</measure>
  <measure number="2">${m[2]}</measure>
  <measure number="3"><barline location="left"><ending number="1" type="start"/></barline>${m[3]}<barline location="right"><ending number="1" type="stop"/><repeat direction="backward"/></barline></measure>
  <measure number="4"><barline location="left"><ending number="2" type="start"/></barline>${m[4]}<barline location="right"><ending number="2" type="stop"/></barline></measure>
  <measure number="5"><attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
    <direction><direction-type><rehearsal>B</rehearsal></direction-type></direction>${m[5]}</measure>
  <measure number="6">${m[6]}</measure>
</part>`;
}

export const SMALL = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>Marcha de Teste</work-title></work>
  <identification><creator type="composer">Fulano</creator><creator type="arranger">Lila Pastore</creator></identification>
  <part-list>
    <score-part id="P1"><part-name>Trumpet in Bb</part-name></score-part>
    <score-part id="P2"><part-name>Trombone</part-name></score-part>
  </part-list>
  ${part('P1', '<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>', [
    n('G', 4, 1, 'eighth'),
    n('C', 5, 2, 'quarter') + n('D', 5, 2, 'quarter'),
    n('E', 5, 4, 'half'),
    n('E', 5, 2, 'quarter') + rest(2),
    n('F', 5, 4, 'half'),
    n('E', 5, 6, 'half', tieStart + '<dot/>'),
    n('E', 5, 2, 'quarter', tieStop) + n('F', 5, 4, 'half'),
  ])}
  ${part('P2', '', [
    rest(1),
    n('C', 3, 2, 'quarter') + n('E', 3, 2, 'quarter'),
    n('C', 3, 4, 'half') + chord('E', 3, 4),
    n('G', 2, 2, 'quarter') + rest(2),
    n('F', 3, 4, 'half'),
    n('G', 3, 6, 'half'),
    n('G', 3, 2, 'quarter') + n('A', 3, 4, 'half'),
  ])}
</score-partwise>`;
