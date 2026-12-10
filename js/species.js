// 生き物のデータ（図鑑の内容と、すみかの条件）。1種＝1件。ここに足せば種が増える。
import { makePieris, makeKabuto, makeAmagaeru } from './creatures.js?v=20261210-1049';
import { B } from './blocks.js?v=20261210-1049';

export const SPECIES = [
  {
    id: 'monshiro', name: 'モンシロチョウ', sci: 'Pieris rapae', group: '昆虫（チョウ目シロチョウ科）', size: '前翅長 約25mm、開いた翅の幅 約5cm',
    make: o => makePieris(o), move: 'flyer',
    habitat: { places: ['草地', '田んぼのあぜ'], time: 'day', near: [B.TANPOPO, B.TALLGRASS], ground: [B.GRASS], max: 6, tempMin: 10 },
    flee: 1.6, fleeCrouch: 0.8, catchable: true,
    food: '幼虫：キャベツなどアブラナ科の葉／成虫：カントウタンポポなどの花の蜜', eatenBy: 'ハナグモ、オオカマキリ、ツバメ',
    life: '卵 → 幼虫（青虫、4回脱皮）→ さなぎ → 成虫。春から秋に何回も世代をくり返す。',
    facts: ['オスは前翅の黒い紋が1つ、メスは2つで、メスの方が付け根が黒っぽい。', '紫外線で見ると、オスとメスで翅の色がちがって見える。チョウどうしはそれで見分けている。'],
  },
  {
    id: 'kabuto', name: 'ヤマトカブトムシ', sci: 'Trypoxylus dichotomus septentrionalis', group: '昆虫（コウチュウ目コガネムシ科）', size: 'オス 約30〜54mm（角をのぞく）',
    make: o => makeKabuto(o), move: 'climber',
    habitat: { places: ['雑木林'], time: 'any', near: [B.LOG], ground: [B.HUMUS], max: 3 },
    flee: 0, catchable: true,
    food: '成虫：クヌギなどの樹液／幼虫：腐葉土', eatenBy: 'ホンドタヌキ、ハシブトガラス',
    life: '卵 → 幼虫（腐葉土の中で約10か月）→ さなぎ → 成虫。成虫は夏の1〜2か月だけ。',
    facts: ['オスの頭の角は、樹液の場所をめぐるけんかで相手をすくい投げるのに使う。', '夜に活動し、昼は落ち葉の下などにかくれていることが多い。'],
  },
  {
    id: 'amagaeru', name: 'ニホンアマガエル', sci: 'Dryophytes japonicus', group: '両生類（無尾目アマガエル科）', size: '体長 約22〜45mm',
    make: o => makeAmagaeru(o), move: 'hopper',
    habitat: { places: ['田んぼ', '小川'], time: 'any', near: [B.WATER], ground: [B.GRASS, B.MUD], max: 5, humMin: 60 },
    flee: 1.2, fleeCrouch: 0.6, catchable: true,
    food: 'イエバエ、アブラムシなどの小さな虫', eatenBy: 'ヤマカガシ、アオサギ',
    life: '卵 → オタマジャクシ（約1か月）→ 子ガエル。田んぼに水が入る初夏に産卵する。',
    facts: ['指先の吸盤で、ガラスや葉の裏にもはりつける。', 'まわりの色に合わせて、緑から灰色・茶色に体の色を変えられる。', '鼻先から目を通って耳（鼓膜）まで、こげ茶の帯がある。'],
  },
];
export const SPECIES_BY_ID = Object.fromEntries(SPECIES.map(s => [s.id, s]));
