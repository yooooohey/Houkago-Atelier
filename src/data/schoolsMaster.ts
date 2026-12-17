export type SchoolCategory = '小学校' | '中学校' | '幼稚園' | '保育園・こども園' | 'その他';
export type SchoolMunicipality = '茅ヶ崎市' | '寒川町' | '平塚市' | '藤沢市' | 'その他';

export interface SchoolRecord {
  name: string;
  address: string;
  phone: string;
  category?: string;
  municipality?: string;
}

/**
 * 茅ヶ崎市・寒川町・平塚市・藤沢市の小中学校・幼稚園・保育園・認定こども園マスタデータ
 * （マスタスプレッドシートの「学校」シートタブ初期登録・選択候補用）
 */
export const DEFAULT_SCHOOLS_MASTER: SchoolRecord[] = [
  // ==========================================
  // 茅ヶ崎市 市立小学校 (19校)
  // ==========================================
  {name: '茅ヶ崎市立茅ヶ崎小学校', address: '神奈川県茅ヶ崎市共恵1-10-23', phone: '0467-83-4535', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立鶴嶺小学校', address: '神奈川県茅ヶ崎市浜之郷477', phone: '0467-85-3155', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立松林小学校', address: '神奈川県茅ヶ崎市菱沼1-1-1', phone: '0467-51-1243', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立西浜小学校', address: '神奈川県茅ヶ崎市南湖6-5-8', phone: '0467-85-1247', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立小出小学校', address: '神奈川県茅ヶ崎市芹沢944', phone: '0467-51-8814', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立松浪小学校', address: '神奈川県茅ヶ崎市松浪1-1-61', phone: '0467-83-4571', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立梅田小学校', address: '神奈川県茅ヶ崎市茅ヶ崎1-6-1', phone: '0467-85-1125', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立香川小学校', address: '神奈川県茅ヶ崎市香川1-33-1', phone: '0467-51-3153', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立浜須賀小学校', address: '神奈川県茅ヶ崎市白浜町3-1', phone: '0467-85-1184', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立鶴が台小学校', address: '神奈川県茅ヶ崎市鶴が台12-1', phone: '0467-52-3341', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立柳島小学校', address: '神奈川県茅ヶ崎市柳島1594', phone: '0467-85-1180', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立小和田小学校', address: '神奈川県茅ヶ崎市小和田3-10-1', phone: '0467-51-1266', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立円蔵小学校', address: '神奈川県茅ヶ崎市円蔵1-13-1', phone: '0467-52-7433', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立今宿小学校', address: '神奈川県茅ヶ崎市今宿192', phone: '0467-85-1120', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立室田小学校', address: '神奈川県茅ヶ崎市室田1-1-1', phone: '0467-53-1241', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立東海岸小学校', address: '神奈川県茅ヶ崎市東海岸南4-10-1', phone: '0467-87-1351', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立浜之郷小学校', address: '神奈川県茅ヶ崎市浜之郷90', phone: '0467-87-6325', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立緑が浜小学校', address: '神奈川県茅ヶ崎市緑が浜1-1', phone: '0467-88-5711', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立汐見台小学校', address: '神奈川県茅ヶ崎市汐見台3-11', phone: '0467-84-0031', category: '小学校', municipality: '茅ヶ崎市'},
  {name: '平和学園小学校', address: '神奈川県茅ヶ崎市富士見町5-2', phone: '0467-87-1663', category: '小学校', municipality: '茅ヶ崎市'},

  // ==========================================
  // 茅ヶ崎市 市立中学校 (13校)
  // ==========================================
  {name: '茅ヶ崎市立第一中学校', address: '神奈川県茅ヶ崎市東海岸南4-10-1', phone: '0467-85-1181', category: '中学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立鶴嶺中学校', address: '神奈川県茅ヶ崎市浜之郷500', phone: '0467-85-2247', category: '中学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立松林中学校', address: '神奈川県茅ヶ崎市室田3-1-1', phone: '0467-52-5147', category: '中学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立西浜中学校', address: '神奈川県茅ヶ崎市南湖6-15-3', phone: '0467-85-3167', category: '中学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立松浪中学校', address: '神奈川県茅ヶ崎市松浪2-6-47', phone: '0467-85-1127', category: '中学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立梅田中学校', address: '神奈川県茅ヶ崎市十間坂3-6-25', phone: '0467-85-1263', category: '中学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立鶴が台中学校', address: '神奈川県茅ヶ崎市鶴が台2-7', phone: '0467-51-1170', category: '中学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立浜須賀中学校', address: '神奈川県茅ヶ崎市松が丘2-8-54', phone: '0467-85-1262', category: '中学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立北陽中学校', address: '神奈川県茅ヶ崎市下寺尾1660', phone: '0467-51-8311', category: '中学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立中島中学校', address: '神奈川県茅ヶ崎市中島1469-2', phone: '0467-85-1183', category: '中学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立円蔵中学校', address: '神奈川県茅ヶ崎市円蔵1-15-1', phone: '0467-53-1244', category: '中学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立赤羽根中学校', address: '神奈川県茅ヶ崎市赤羽根3030', phone: '0467-53-2011', category: '中学校', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎市立萩園中学校', address: '神奈川県茅ヶ崎市萩園2425', phone: '0467-82-9192', category: '中学校', municipality: '茅ヶ崎市'},

  // ==========================================
  // 茅ヶ崎市 幼稚園・保育園・認定こども園
  // ==========================================
  {name: '香川富士見丘幼稚園', address: '神奈川県茅ヶ崎市香川4-50-27', phone: '0467-86-6340', category: '幼稚園', municipality: '茅ヶ崎市'},
  {name: '恵泉幼稚園', address: '神奈川県茅ヶ崎市中海岸3-1-19', phone: '0467-87-0576', category: '幼稚園', municipality: '茅ヶ崎市'},
  {name: '高砂幼稚園', address: '神奈川県茅ヶ崎市東海岸北1-3-31', phone: '0467-86-8880', category: '幼稚園', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎すみれ幼稚園', address: '神奈川県茅ヶ崎市高田2-2-3', phone: '0467-51-9000', category: '幼稚園', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎浜見平幼稚園', address: '神奈川県茅ヶ崎市松尾6-11', phone: '0467-82-8518', category: '幼稚園', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎みなもと幼稚園', address: '神奈川県茅ヶ崎市萩園2217', phone: '0467-86-5899', category: '幼稚園', municipality: '茅ヶ崎市'},
  {name: '浜竹幼稚園', address: '神奈川県茅ヶ崎市浜竹3-4-53', phone: '0467-82-0464', category: '幼稚園', municipality: '茅ヶ崎市'},
  {name: 'ひかりの子幼稚園', address: '神奈川県茅ヶ崎市芹沢913', phone: '0467-51-0103', category: '幼稚園', municipality: '茅ヶ崎市'},
  {name: 'まつなみ幼稚園', address: '神奈川県茅ヶ崎市松浪1-3-32', phone: '0467-83-3510', category: '幼稚園', municipality: '茅ヶ崎市'},
  {name: 'めぐみの子幼稚園', address: '神奈川県茅ヶ崎市下寺尾406-1', phone: '0467-52-7020', category: '幼稚園', municipality: '茅ヶ崎市'},
  {name: '聖鳩幼稚園', address: '神奈川県茅ヶ崎市東海岸北3-10-4', phone: '0467-82-2573', category: '幼稚園', municipality: '茅ヶ崎市'},
  {name: '認定こども園平和学園幼稚園', address: '神奈川県茅ヶ崎市富士見町5-2', phone: '0467-87-1661', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: '認定こども園湘南やまゆり幼稚園', address: '神奈川県茅ヶ崎市円蔵2-14-12', phone: '0467-51-4297', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: '認定こども園湘南やまゆり第二幼稚園', address: '神奈川県茅ヶ崎市円蔵2350', phone: '0467-85-2146', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: '認定こども園湘南マドカ幼稚園', address: '神奈川県茅ヶ崎市円蔵1-20-15', phone: '0467-54-2363', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: 'ひまわり愛児園', address: '神奈川県茅ヶ崎市南湖4-13-30', phone: '0467-86-8260', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: '十間坂こども園', address: '神奈川県茅ヶ崎市十間坂2-2-13', phone: '0467-82-3288', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: '梅雲こども園', address: '神奈川県茅ヶ崎市下町屋2-14-15', phone: '0467-86-5650', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: '西久保こども園', address: '神奈川県茅ヶ崎市西久保596-7', phone: '0467-85-4510', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: '松が丘こども園', address: '神奈川県茅ヶ崎市松が丘1-1-72', phone: '0467-86-5733', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: '茅ヶ崎松若こども園', address: '神奈川県茅ヶ崎市小和田2-12-47', phone: '0467-52-2061', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: '香川保育園', address: '神奈川県茅ヶ崎市香川4-46-1', phone: '0467-57-6002', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: '小和田保育園', address: '神奈川県茅ヶ崎市松浪1-8-4', phone: '0467-82-8571', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: '鶴が台保育園', address: '神奈川県茅ヶ崎市鶴が台10-8', phone: '0467-51-0782', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: '中海岸保育園', address: '神奈川県茅ヶ崎市中海岸1-2-42', phone: '0467-59-1530', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: '浜須賀保育園', address: '神奈川県茅ヶ崎市松が丘2-8-60', phone: '0467-87-2034', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: '浜見平保育園', address: '神奈川県茅ヶ崎市浜見平11-1', phone: '0467-83-1011', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: '室田保育園', address: '神奈川県茅ヶ崎市室田1-3-13', phone: '0467-53-1225', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: 'まなびの森保育園辻堂', address: '神奈川県茅ヶ崎市赤松町5-33', phone: '0467-38-4512', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: 'なぎさ保育園', address: '神奈川県茅ヶ崎市甘沼898', phone: '0467-52-0008', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: 'なぎさ第二保育園', address: '神奈川県茅ヶ崎市甘沼244-3', phone: '0467-52-7009', category: '保育園・こども園', municipality: '茅ヶ崎市'},
  {name: '湘南幼児学園', address: '神奈川県茅ヶ崎市汐見台3-15', phone: '0467-82-2709', category: '保育園・こども園', municipality: '茅ヶ崎市'},

  // ==========================================
  // 寒川町 町立小学校 (5校)
  // ==========================================
  {name: '寒川町立寒川小学校', address: '神奈川県高座郡寒川町宮山934', phone: '0467-75-0032', category: '小学校', municipality: '寒川町'},
  {name: '寒川町立一之宮小学校', address: '神奈川県高座郡寒川町一之宮7-3-1', phone: '0467-75-0058', category: '小学校', municipality: '寒川町'},
  {name: '寒川町立旭小学校', address: '神奈川県高座郡寒川町倉見1675-3', phone: '0467-75-0359', category: '小学校', municipality: '寒川町'},
  {name: '寒川町立小谷小学校', address: '神奈川県高座郡寒川町小谷4-5-1', phone: '0467-75-3671', category: '小学校', municipality: '寒川町'},
  {name: '寒川町立南小学校', address: '神奈川県高座郡寒川町一之宮9-9-1', phone: '0467-74-7444', category: '小学校', municipality: '寒川町'},

  // ==========================================
  // 寒川町 町立中学校 (3校)
  // ==========================================
  {name: '寒川町立寒川中学校', address: '神奈川県高座郡寒川町一之宮3-9-1', phone: '0467-75-0051', category: '中学校', municipality: '寒川町'},
  {name: '寒川町立旭が丘中学校', address: '神奈川県高座郡寒川町小動933', phone: '0467-75-5553', category: '中学校', municipality: '寒川町'},
  {name: '寒川町立寒川東中学校', address: '神奈川県高座郡寒川町岡田718', phone: '0467-74-0332', category: '中学校', municipality: '寒川町'},

  // ==========================================
  // 寒川町 幼稚園・保育園・認定こども園
  // ==========================================
  {name: '一之宮相和幼稚園', address: '神奈川県高座郡寒川町一之宮4-14-7', phone: '0467-74-3754', category: '幼稚園', municipality: '寒川町'},
  {name: '倉見幼稚園', address: '神奈川県高座郡寒川町倉見2299', phone: '0467-75-6689', category: '幼稚園', municipality: '寒川町'},
  {name: '寒川さくら幼稚園', address: '神奈川県高座郡寒川町岡田4-20-35', phone: '0467-75-0728', category: '保育園・こども園', municipality: '寒川町'},
  {name: '湘南こども園', address: '神奈川県高座郡寒川町大曲1-1-1', phone: '0467-84-9229', category: '保育園・こども園', municipality: '寒川町'},
  {name: 'さむかわ保育園', address: '神奈川県高座郡寒川町宮山935', phone: '0467-75-0134', category: '保育園・こども園', municipality: '寒川町'},
  {name: '旭保育園', address: '神奈川県高座郡寒川町宮山2194', phone: '0467-75-0773', category: '保育園・こども園', municipality: '寒川町'},
  {name: '一之宮愛児園', address: '神奈川県高座郡寒川町一之宮8-3-1', phone: '0467-75-0729', category: '保育園・こども園', municipality: '寒川町'},
  {name: '寒川湘南保育園', address: '神奈川県高座郡寒川町大曲1-10-7', phone: '0467-75-9100', category: '保育園・こども園', municipality: '寒川町'},
  {name: 'そうわ保育園', address: '神奈川県高座郡寒川町一之宮4-5-10', phone: '0467-75-0066', category: '保育園・こども園', municipality: '寒川町'},
  {name: 'ちゃいるどほーむ', address: '神奈川県高座郡寒川町岡田2-22-16 ルヴァンベールII 1F', phone: '0467-81-5413', category: '保育園・こども園', municipality: '寒川町'},

  // ==========================================
  // 平塚市 市立小学校 (28校 + 分校)
  // ==========================================
  {name: '平塚市立崇善小学校', address: '神奈川県平塚市浅間町4-3', phone: '0463-32-0158', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立港小学校', address: '神奈川県平塚市夕陽ケ丘22-1', phone: '0463-21-0412', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立松原小学校', address: '神奈川県平塚市天沼7-10', phone: '0463-21-0413', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立富士見小学校', address: '神奈川県平塚市中里10-1', phone: '0463-31-0049', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立花水小学校', address: '神奈川県平塚市龍城ケ丘5-62', phone: '0463-31-0843', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立旭小学校', address: '神奈川県平塚市河内1-4-1', phone: '0463-32-0136', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立大野小学校', address: '神奈川県平塚市東真土2-1-1', phone: '0463-55-1065', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立中原小学校', address: '神奈川県平塚市御殿2-8-9', phone: '0463-31-0949', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立豊田小学校', address: '神奈川県平塚市豊田宮下552', phone: '0463-31-1522', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立神田小学校', address: '神奈川県平塚市田村6-1-1', phone: '0463-55-0006', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立城島小学校', address: '神奈川県平塚市小鍋島608-3', phone: '0463-55-1550', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立岡崎小学校', address: '神奈川県平塚市岡崎3430', phone: '0463-58-0158', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立金田小学校', address: '神奈川県平塚市入野514', phone: '0463-58-1128', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立土屋小学校', address: '神奈川県平塚市土屋3004-2', phone: '0463-58-1414', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立吉沢小学校', address: '神奈川県平塚市上吉沢465', phone: '0463-58-0432', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立金目小学校', address: '神奈川県平塚市南金目907', phone: '0463-58-0020', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立横内小学校', address: '神奈川県平塚市横内2687', phone: '0463-55-2530', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立八幡小学校', address: '神奈川県平塚市東八幡3-8-1', phone: '0463-22-3773', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立南原小学校', address: '神奈川県平塚市南原1-11-31', phone: '0463-32-7882', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立真土小学校', address: '神奈川県平塚市西真土4-3-1', phone: '0463-54-0627', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立松が丘小学校', address: '神奈川県平塚市東中原1-12-2', phone: '0463-54-1624', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立相模小学校', address: '神奈川県平塚市大神5-13-1', phone: '0463-55-0022', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立なでしこ小学校', address: '神奈川県平塚市花水台42-1', phone: '0463-34-1600', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立勝原小学校', address: '神奈川県平塚市高村45', phone: '0463-34-2520', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立松延小学校', address: '神奈川県平塚市纒3-21-1', phone: '0463-31-9551', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立みずほ小学校', address: '神奈川県平塚市北金目2-39-1', phone: '0463-59-2191', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立山下小学校', address: '神奈川県平塚市山下3-25-1', phone: '0463-34-4746', category: '小学校', municipality: '平塚市'},
  {name: '平塚市立大原小学校', address: '神奈川県平塚市大原1-14', phone: '0463-33-2225', category: '小学校', municipality: '平塚市'},

  // ==========================================
  // 平塚市 市立中学校 (15校)
  // ==========================================
  {name: '平塚市立江陽中学校', address: '神奈川県平塚市浅間町8-1', phone: '0463-21-0414', category: '中学校', municipality: '平塚市'},
  {name: '平塚市立太洋中学校', address: '神奈川県平塚市高浜台7-1', phone: '0463-21-0419', category: '中学校', municipality: '平塚市'},
  {name: '平塚市立春日野中学校', address: '神奈川県平塚市中里33-1', phone: '0463-31-0420', category: '中学校', municipality: '平塚市'},
  {name: '平塚市立浜岳中学校', address: '神奈川県平塚市龍城ケ丘4-26', phone: '0463-31-0479', category: '中学校', municipality: '平塚市'},
  {name: '平塚市立大野中学校', address: '神奈川県平塚市東中原1-12-1', phone: '0463-55-1568', category: '中学校', municipality: '平塚市'},
  {name: '平塚市立神田中学校', address: '神奈川県平塚市田村4-31-1', phone: '0463-54-1623', category: '中学校', municipality: '平塚市'},
  {name: '平塚市立土沢中学校', address: '神奈川県平塚市土屋2244', phone: '0463-58-6680', category: '中学校', municipality: '平塚市'},
  {name: '平塚市立金旭中学校', address: '神奈川県平塚市広川12', phone: '0463-58-0151', category: '中学校', municipality: '平塚市'},
  {name: '平塚市立中原中学校', address: '神奈川県平塚市御殿4-5-1', phone: '0463-33-2151', category: '中学校', municipality: '平塚市'},
  {name: '平塚市立大住中学校', address: '神奈川県平塚市城所649', phone: '0463-54-0626', category: '中学校', municipality: '平塚市'},
  {name: '平塚市立山城中学校', address: '神奈川県平塚市高村166', phone: '0463-34-2530', category: '中学校', municipality: '平塚市'},
  {name: '平塚市立神明中学校', address: '神奈川県平塚市四之宮1-10-1', phone: '0463-23-6215', category: '中学校', municipality: '平塚市'},
  {name: '平塚市立金目中学校', address: '神奈川県平塚市南金目1013-2', phone: '0463-58-8558', category: '中学校', municipality: '平塚市'},
  {name: '平塚市立横内中学校', address: '神奈川県平塚市横内1948-3', phone: '0463-55-8131', category: '中学校', municipality: '平塚市'},
  {name: '平塚市立旭陵中学校', address: '神奈川県平塚市日向岡2-9-1', phone: '0463-59-0400', category: '中学校', municipality: '平塚市'},

  // ==========================================
  // 平塚市 幼稚園・保育園・認定こども園
  // ==========================================
  {name: '平塚市立ひばり幼稚園', address: '神奈川県平塚市御殿2-17-5', phone: '0463-31-3828', category: '幼稚園', municipality: '平塚市'},
  {name: '育英幼稚園', address: '神奈川県平塚市出縄195', phone: '0463-33-2215', category: '幼稚園', municipality: '平塚市'},
  {name: '黒部丘幼稚園', address: '神奈川県平塚市黒部丘27-4', phone: '0463-79-5733', category: '幼稚園', municipality: '平塚市'},
  {name: 'さきとり幼稚園', address: '神奈川県平塚市四之宮4-14-22', phone: '0463-54-3558', category: '幼稚園', municipality: '平塚市'},
  {name: 'つるみね幼稚園', address: '神奈川県平塚市浅間町1-6', phone: '0463-22-2007', category: '幼稚園', municipality: '平塚市'},
  {name: 'つくし幼稚園', address: '神奈川県平塚市飯島6', phone: '0463-58-7111', category: '幼稚園', municipality: '平塚市'},
  {name: '清水学園付属幼稚園', address: '神奈川県平塚市根坂間645', phone: '0463-58-8080', category: '幼稚園', municipality: '平塚市'},
  {name: '認定こども園大神美里幼稚園', address: '神奈川県平塚市大神5-12-1', phone: '0463-54-3288', category: '保育園・こども園', municipality: '平塚市'},
  {name: '認定こども園神田幼稚園', address: '神奈川県平塚市大神1-1-18', phone: '0463-55-0841', category: '保育園・こども園', municipality: '平塚市'},
  {name: '認定こども園大野幼稚園', address: '神奈川県平塚市東八幡1-16-39', phone: '0463-21-7302', category: '保育園・こども園', municipality: '平塚市'},
  {name: '認定こども園さなだ幼稚園', address: '神奈川県平塚市真田4-10-15', phone: '0463-58-0001', category: '保育園・こども園', municipality: '平塚市'},
  {name: '認定こども園道和幼稚園', address: '神奈川県平塚市豊原町26-24', phone: '0463-31-0595', category: '保育園・こども園', municipality: '平塚市'},
  {name: '認定こども園東中原幼稚園', address: '神奈川県平塚市東中原2-23-3', phone: '0463-33-4849', category: '保育園・こども園', municipality: '平塚市'},
  {name: '認定こども園なでしこ幼稚園', address: '神奈川県平塚市平塚1-14-3', phone: '0463-31-2471', category: '保育園・こども園', municipality: '平塚市'},
  {name: '平塚めぐみこども園', address: '神奈川県平塚市纒100-2', phone: '0463-32-3422', category: '保育園・こども園', municipality: '平塚市'},
  {name: '平塚市港こども園', address: '神奈川県平塚市夕陽ケ丘22-3', phone: '0463-22-4189', category: '保育園・こども園', municipality: '平塚市'},
  {name: '平塚市神田保育園', address: '神奈川県平塚市田村6-14-1', phone: '0463-55-1071', category: '保育園・こども園', municipality: '平塚市'},
  {name: '平塚市南原保育園', address: '神奈川県平塚市南原1-5-3', phone: '0463-31-5993', category: '保育園・こども園', municipality: '平塚市'},
  {name: '平塚市吉沢保育園', address: '神奈川県平塚市上吉沢331', phone: '0463-58-0412', category: '保育園・こども園', municipality: '平塚市'},
  {name: '平塚市しらさぎ保育園', address: '神奈川県平塚市東中原2-14-2', phone: '0463-31-2622', category: '保育園・こども園', municipality: '平塚市'},
  {name: '平塚市夕陽ケ丘保育園', address: '神奈川県平塚市夕陽ケ丘10-7', phone: '0463-21-0059', category: '保育園・こども園', municipality: '平塚市'},
  {name: '平塚市若草保育園', address: '神奈川県平塚市横内2401', phone: '0463-54-0221', category: '保育園・こども園', municipality: '平塚市'},
  {name: '平塚市大神保育園', address: '神奈川県平塚市大神5-3-72', phone: '0463-55-6620', category: '保育園・こども園', municipality: '平塚市'},
  {name: '平塚保育園', address: '神奈川県平塚市宮の前12-2', phone: '0463-21-1425', category: '保育園・こども園', municipality: '平塚市'},
  {name: '明石町保育園', address: '神奈川県平塚市明石町15-16', phone: '0463-21-0789', category: '保育園・こども園', municipality: '平塚市'},
  {name: '柳町保育園', address: '神奈川県平塚市柳町4-15', phone: '0463-21-2292', category: '保育園・こども園', municipality: '平塚市'},
  {name: 'あさひ保育園', address: '神奈川県平塚市河内1-6-19', phone: '0463-32-2137', category: '保育園・こども園', municipality: '平塚市'},
  {name: '富士見保育園', address: '神奈川県平塚市富士見町11-20', phone: '0463-31-3310', category: '保育園・こども園', municipality: '平塚市'},
  {name: '花水さくら保育園', address: '神奈川県平塚市花水台32-15', phone: '0463-33-3939', category: '保育園・こども園', municipality: '平塚市'},

  // ==========================================
  // 藤沢市 市立小学校 (35校)
  // ==========================================
  {name: '藤沢市立藤沢小学校', address: '神奈川県藤沢市本町1-9-1', phone: '0466-25-7533', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立明治小学校', address: '神奈川県藤沢市城南3-3-1', phone: '0466-33-2442', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立鵠沼小学校', address: '神奈川県藤沢市本鵠沼5-4-23', phone: '0466-23-3119', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立本町小学校', address: '神奈川県藤沢市本町2-6-17', phone: '0466-26-1577', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立村岡小学校', address: '神奈川県藤沢市弥勒寺1-16-1', phone: '0466-26-3290', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立六会小学校', address: '神奈川県藤沢市亀井野550', phone: '0466-81-3665', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立辻堂小学校', address: '神奈川県藤沢市辻堂東海岸1-17-1', phone: '0466-33-4121', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立鵠洋小学校', address: '神奈川県藤沢市鵠沼桜が岡3-16-38', phone: '0466-26-3989', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立片瀬小学校', address: '神奈川県藤沢市片瀬2-14-29', phone: '0466-26-1440', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立大道小学校', address: '神奈川県藤沢市朝日町3-3', phone: '0466-26-3976', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立秋葉台小学校', address: '神奈川県藤沢市遠藤2959', phone: '0466-87-3014', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立御所見小学校', address: '神奈川県藤沢市打戻1902', phone: '0466-48-0022', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立長後小学校', address: '神奈川県藤沢市長後770', phone: '0466-44-0129', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立八松小学校', address: '神奈川県藤沢市辻堂元町3-1-6', phone: '0466-34-3311', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立高砂小学校', address: '神奈川県藤沢市辻堂西海岸2-1-1', phone: '0466-33-3151', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立善行小学校', address: '神奈川県藤沢市善行団地6-1', phone: '0466-81-4431', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立富士見台小学校', address: '神奈川県藤沢市下土棚591-1', phone: '0466-44-1025', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立鵠南小学校', address: '神奈川県藤沢市鵠沼海岸4-7-34', phone: '0466-34-0179', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立浜見小学校', address: '神奈川県藤沢市辻堂西海岸1-4-1', phone: '0466-33-3331', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立俣野小学校', address: '神奈川県藤沢市西俣野2660', phone: '0466-81-2244', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立大越小学校', address: '神奈川県藤沢市善行坂1-19-1', phone: '0466-81-5421', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立羽鳥小学校', address: '神奈川県藤沢市羽鳥3-1-1', phone: '0466-36-3231', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立湘南台小学校', address: '神奈川県藤沢市湘南台5-23', phone: '0466-43-3682', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立大庭小学校', address: '神奈川県藤沢市大庭5307-7', phone: '0466-87-3211', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立亀井野小学校', address: '神奈川県藤沢市亀井野3-31', phone: '0466-81-2551', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立新林小学校', address: '神奈川県藤沢市川名400', phone: '0466-27-3131', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立中里小学校', address: '神奈川県藤沢市獺郷68', phone: '0466-48-1115', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立滝の沢小学校', address: '神奈川県藤沢市遠藤641-3', phone: '0466-87-3111', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立大鋸小学校', address: '神奈川県藤沢市大鋸1020', phone: '0466-25-3171', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立天神小学校', address: '神奈川県藤沢市天神町1-1', phone: '0466-81-3311', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立駒寄小学校', address: '神奈川県藤沢市大庭5527-2', phone: '0466-87-4611', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立高谷小学校', address: '神奈川県藤沢市村岡東2-13-1', phone: '0466-28-5660', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立小糸小学校', address: '神奈川県藤沢市大庭5062-1', phone: '0466-87-5111', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立大清水小学校', address: '神奈川県藤沢市大鋸1433', phone: '0466-28-3111', category: '小学校', municipality: '藤沢市'},
  {name: '藤沢市立石川小学校', address: '神奈川県藤沢市石川4-13-1', phone: '0466-87-3251', category: '小学校', municipality: '藤沢市'},
  {name: '湘南学園小学校', address: '神奈川県藤沢市鵠沼松が岡4-1-32', phone: '0466-23-6613', category: '小学校', municipality: '藤沢市'},
  {name: '湘南白百合学園小学校', address: '神奈川県藤沢市片瀬海岸2-2-30', phone: '0466-22-4432', category: '小学校', municipality: '藤沢市'},

  // ==========================================
  // 藤沢市 市立中学校 (19校)
  // ==========================================
  {name: '藤沢市立第一中学校', address: '神奈川県藤沢市鵠沼神明5-10-9', phone: '0466-25-3100', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立明治中学校', address: '神奈川県藤沢市辻堂新町2-13-1', phone: '0466-33-1300', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立鵠沼中学校', address: '神奈川県藤沢市鵠沼桜が岡4-3-37', phone: '0466-25-6255', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立六会中学校', address: '神奈川県藤沢市亀井野1000', phone: '0466-81-2802', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立片瀬中学校', address: '神奈川県藤沢市片瀬山4-1-1', phone: '0466-26-2814', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立御所見中学校', address: '神奈川県藤沢市用田500', phone: '0466-48-1014', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立湘洋中学校', address: '神奈川県藤沢市辻堂東海岸4-17-1', phone: '0466-33-2215', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立長後中学校', address: '神奈川県藤沢市下土棚590', phone: '0466-44-0341', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立藤ヶ岡中学校', address: '神奈川県藤沢市藤が岡3-18-1', phone: '0466-26-5197', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立高浜中学校', address: '神奈川県藤沢市辻堂西海岸1-4-3', phone: '0466-34-5225', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立善行中学校', address: '神奈川県藤沢市石川3988-1', phone: '0466-82-2212', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立秋葉台中学校', address: '神奈川県藤沢市遠藤2000-2', phone: '0466-87-6815', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立大庭中学校', address: '神奈川県藤沢市大庭5416-6', phone: '0466-87-5271', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立村岡中学校', address: '神奈川県藤沢市弥勒寺2-1-27', phone: '0466-27-6421', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立湘南台中学校', address: '神奈川県藤沢市湘南台7-18-1', phone: '0466-45-4811', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立高倉中学校', address: '神奈川県藤沢市高倉1122', phone: '0466-45-5320', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立滝の沢中学校', address: '神奈川県藤沢市遠藤699-3', phone: '0466-87-9148', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立大清水中学校', address: '神奈川県藤沢市大鋸1400', phone: '0466-82-2503', category: '中学校', municipality: '藤沢市'},
  {name: '藤沢市立羽鳥中学校', address: '神奈川県藤沢市羽鳥4-13-14', phone: '0466-36-3111', category: '中学校', municipality: '藤沢市'},

  // ==========================================
  // 藤沢市 幼稚園・保育園・認定こども園
  // ==========================================
  {name: '聖和学院第二幼稚園', address: '神奈川県藤沢市辻堂6-18-11', phone: '0466-36-0406', category: '幼稚園', municipality: '藤沢市'},
  {name: 'のぞみ幼稚園', address: '神奈川県藤沢市辻堂6-18-36', phone: '0466-34-9511', category: '幼稚園', municipality: '藤沢市'},
  {name: '辻堂二葉幼稚園', address: '神奈川県藤沢市辻堂元町4-13-3', phone: '0466-34-4128', category: '幼稚園', municipality: '藤沢市'},
  {name: '鵠沼幼稚園', address: '神奈川県藤沢市鵠沼桜が岡3-5-20', phone: '0466-22-5321', category: '幼稚園', municipality: '藤沢市'},
  {name: 'もみじ幼稚園', address: '神奈川県藤沢市鵠沼桜が岡1-5-13', phone: '0466-22-8285', category: '幼稚園', municipality: '藤沢市'},
  {name: '富士幼稚園', address: '神奈川県藤沢市本鵠沼1-3-7', phone: '0466-23-2272', category: '幼稚園', municipality: '藤沢市'},
  {name: '鵠沼めぐみルーテル幼稚園', address: '神奈川県藤沢市鵠沼松が岡1-1-6', phone: '0466-22-3574', category: '幼稚園', municipality: '藤沢市'},
  {name: '湘南学園幼稚園', address: '神奈川県藤沢市鵠沼松が岡4-1-32', phone: '0466-23-6611', category: '幼稚園', municipality: '藤沢市'},
  {name: '聖マルコ幼稚園', address: '神奈川県藤沢市鵠沼海岸7-10-20', phone: '0466-34-5315', category: '幼稚園', municipality: '藤沢市'},
  {name: 'みくに幼稚園', address: '神奈川県藤沢市鵠沼花沢町2-5', phone: '0466-23-1893', category: '幼稚園', municipality: '藤沢市'},
  {name: '片瀬のぞみ幼稚園', address: '神奈川県藤沢市片瀬4-3-14', phone: '0466-22-4637', category: '幼稚園', municipality: '藤沢市'},
  {name: '湘南白百合学園幼稚園', address: '神奈川県藤沢市片瀬海岸2-10-1', phone: '0466-22-4432', category: '幼稚園', municipality: '藤沢市'},
  {name: 'むらおか幼稚園', address: '神奈川県藤沢市弥勒寺2-3-19', phone: '0466-25-2020', category: '幼稚園', municipality: '藤沢市'},
  {name: '善行森の幼稚園', address: '神奈川県藤沢市石川3914-1', phone: '0466-82-1515', category: '幼稚園', municipality: '藤沢市'},
  {name: '聖園女学院附属聖園マリア幼稚園', address: '神奈川県藤沢市善行7-2-1', phone: '0466-81-4141', category: '幼稚園', municipality: '藤沢市'},
  {name: '認定こども園青木幼稚園', address: '神奈川県藤沢市円行2-10-13', phone: '0466-45-9811', category: '保育園・こども園', municipality: '藤沢市'},
  {name: '認定こども園秋葉台幼稚園', address: '神奈川県藤沢市遠藤2958-3', phone: '0466-87-6055', category: '保育園・こども園', municipality: '藤沢市'},
  {name: '認定こども園広田幼稚園', address: '神奈川県藤沢市湘南台5-28-1', phone: '0466-44-6335', category: '保育園・こども園', municipality: '藤沢市'},
  {name: '認定こども園藤沢いずみ幼稚園', address: '神奈川県藤沢市亀井野3224', phone: '0466-81-2808', category: '保育園・こども園', municipality: '藤沢市'},
  {name: '認定こども園相模幼稚園', address: '神奈川県藤沢市下土棚550', phone: '0466-40-0005', category: '保育園・こども園', municipality: '藤沢市'},
  {name: '認定こども園こばやし幼稚園', address: '神奈川県藤沢市遠藤641-13', phone: '0466-87-8040', category: '保育園・こども園', municipality: '藤沢市'},
  {name: '藤沢市立辻堂保育園', address: '神奈川県藤沢市羽鳥1-1-70', phone: '0466-36-6695', category: '保育園・こども園', municipality: '藤沢市'},
  {name: '藤沢市立高山保育園', address: '神奈川県藤沢市辻堂新町4-2-3', phone: '0466-33-1022', category: '保育園・こども園', municipality: '藤沢市'},
  {name: '藤沢市立鵠沼保育園', address: '神奈川県藤沢市本鵠沼3-16-25', phone: '0466-36-4594', category: '保育園・こども園', municipality: '藤沢市'},
  {name: '藤沢市立浜見保育園', address: '神奈川県藤沢市鵠沼海岸4-7-34', phone: '0466-34-4545', category: '保育園・こども園', municipality: '藤沢市'},
  {name: '藤沢市立善行保育園', address: '神奈川県藤沢市善行2-18-1', phone: '0466-81-6169', category: '保育園・こども園', municipality: '藤沢市'},
  {name: '藤沢市立善行乳児保育園', address: '神奈川県藤沢市善行2-18-5', phone: '0466-82-0521', category: '保育園・こども園', municipality: '藤沢市'},
];
