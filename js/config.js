// 同学打开网页就能看总表，不用改这里。
// 要让投稿和审核在所有人之间同步，才需要填下面两项。
// 填的是 anon public key。不要把 service_role 写进来，那个密钥不能出现在网页里。
window.BULLETIN_CONFIG = {
  orgName: "南京大学计算机学院学生会学术科创部",
  siteName: "计算机学院科创快报",
  supabaseUrl: "",
  supabaseAnonKey: "",
  // 下面两个口令只在「这台电脑上试用」时有效，写进仓库也影响不到别人的浏览器。
  demoMemberPassword: "member",
  demoAdminPassword: "kechuang-admin",
};
