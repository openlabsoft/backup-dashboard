// How long the room of a disk will do, in words. Nothing here may need Node: the page says it too.
export const fullIn = (days: number) => (days < 1 ? "하루 안에 가득 참" : days > 365 ? "가득 차기까지 1년 넘게 남음" : `약 ${days}일 뒤 가득 참`);
export const TREND = { days: 30, least: 7, sure: 0.6 }; // how far back the free room is looked at, of how many days there has to be a record, and how much of it has to point down
