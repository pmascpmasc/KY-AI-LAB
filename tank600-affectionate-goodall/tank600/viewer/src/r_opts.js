// TANK600-R 兩款車跑沙崙賽道時的模擬設定。展示頁、viewer/summary.mjs 與 tank600r/sim/run_course.mjs 共用，三處結果才會一致。
// 樓梯：橡膠履齒卡在階緣，牽引靠嚙合而不是平面摩擦，等效係數取 0.9（假設）。障礙上的車速取 0.25 m/s。
export const R_SIM_OPTS = { mu: { 3: [0.9, '階緣（履齒嚙合）'] }, cfg: { vObstacle: 0.25 } };
