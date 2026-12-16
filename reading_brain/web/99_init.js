/* ---------- 启动 ---------- */
resyncLocal();
updateBadges();
applyCustColors();
applyFont(store.get("rb_font",""));
applyBg();
paintReviewN();
route();
if(window.__restored) setTimeout(function(){ toast("已从文件夹里的备份恢复了你的收藏、批注等数据"); }, 900);
setTimeout(pushUserData, 2600);
