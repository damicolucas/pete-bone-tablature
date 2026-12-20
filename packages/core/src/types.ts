/** Ticks por semínima. 1 colcheia = 240, 1 semicolcheia = 120. */
export const PPQ = 480;

export type Ticks = number;
/** Altura em MIDI, sempre em som real (concert pitch). */
export type Pitch = number;
export type Instrument = 'trompete' | 'trombone';

/** Fórmula de compasso: 2/4, 3/4, 4/4, 6/8... */
export interface Meter {
  beats: number;
  unit: 2 | 4 | 8;
}

export type Position = 1 | 2 | 3 | 4 | 5 | 6 | 7;
/** 1–5 nos dois instrumentos; a 6ª (Dó6 a Lá♭5) só existe no trompete. */
export type Embouchure = 1 | 2 | 3 | 4 | 5 | 6;

export interface Fingering {
  position: Position;
  embouchure: Embouchure;
}

export interface Arrangement {
  schemaVersion: 1;
  id: string;
  /** Nome da música. */
  title: string;
  /** Artista ou compositor original, se houver. */
  artist?: string;
  /** Fanfarra/grupo dono do arranjo (vai no cabeçalho do cartão). */
  ensemble?: string;
  arranger?: string;
  /** Entrada/contagem anotada no cabeçalho do cartão (ex.: "Ent: 3/4 - 5" na HONK). */
  entry?: string;
  /**
   * Contagem da regente antes de a fanfarra entrar, uma palavra por tempo
   * (ex.: ["3", "4"] ou ["1", "2", "3", "4"]). O player conta assim. Sem ela, conta um compasso.
   */
  countIn?: string[];
  /** v1, v2... vai no rodapé do cartão. */
  version: number;
  /** Fórmula inicial da música. */
  meter: Meter;
  /** Andamento inicial, em semínimas por minuto. */
  tempoBpm: number;
  sections: Section[];
  /**
   * Trechos com ritmo provisório (vieram de um caderno sem ritmo): cada nota
   * vale uma colcheia até alguém marcar o ritmo de verdade (toque no editor).
   */
  rhythmPending?: { voiceId: string; sectionId: string }[];
  /** Observações do cartão que não viraram notas (ex.: "Intro: 1ª trBones 1 | 2ª +trBones 2"). */
  remarks?: string[];
  /** Ids de seção na ordem tocada, ex.: ['intro','A','A','B']. */
  form: string[];
  voices: Voice[];
}

export interface Section {
  id: string;
  name: string;
  /** Frase da letra que fecha a seção, para o grupo se achar ("Chegou a turma do funil..."). */
  cue?: string;
  bars: Bar[];
  /** Casas no fim da seção (1ª e 2ª vez). */
  endings?: Ending[];
}

export interface Ending {
  number: 1 | 2;
  bars: Bar[];
}

export interface Bar {
  /** Único no arranjo inteiro. */
  id: string;
  /** Só quando muda; senão herda do compasso anterior. */
  meter?: Meter;
  /** Só quando muda; senão herda do compasso anterior. Semínimas por minuto. */
  tempoBpm?: number;
  /** Compasso incompleto (anacruse): não recebe número e não toca quando a seção se repete em seguida. */
  pickup?: boolean;
  /** Duração real de um compasso incompleto. Padrão: a da fórmula. */
  length?: Ticks;
  fermata?: boolean;
}

export interface Voice {
  id: string;
  name: string;
  instrument: Instrument;
  notes: NoteEvent[];
}

export interface NoteEvent {
  id: string;
  /** Bar.id: a nota pertence ao compasso. */
  bar: string;
  /** Posição dentro do compasso. */
  start: Ticks;
  /** Pode passar do fim do compasso (ligadura). */
  dur: Ticks;
  pitch: Pitch;
  /**
   * Linhas alternativas (a/b): o trecho tem duas (ou mais) linhas paralelas e
   * cada músico escolhe UMA e segue nela até o fim da seção. `pitch` é a
   * linha 1; `alternatives[0]` é a linha 2, e assim por diante. Num trecho com
   * linhas, toda nota traz todas as linhas, mesmo quando são iguais ("2/2").
   */
  alternatives?: Pitch[];
  /** Posição + prateleira de cada linha alternativa, como escrito no caderno (null = calcular). */
  altFingerings?: (Fingering | null)[];
  /** Override manual; senão é calculado por toFingering. */
  fingering?: Fingering;
  /** Como a nota está escrita no caderno (para a versão resumida sair igual ao papel). */
  written?: Written;
}

/** O que vem depois do número no caderno. */
export interface Written {
  /** Texto até o próximo número na mesma linha: "" (colado), " ", "-", " - ", "...", "~"… */
  after?: string;
  /** Texto antes do número, quando ele abre a linha ("...111": vem segurando de antes). */
  before?: string;
  /** A linha do caderno termina nesta nota. */
  lineEnd?: true;
  /**
   * Distância até o próximo número, em corpos da letra, como no papel. A fanfarra mostra o tempo
   * pela distância: números do mesmo tempo mais juntos, tempos diferentes mais longe.
   */
  gap?: number;
}
