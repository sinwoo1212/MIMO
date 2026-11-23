export function emailError(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? '' : '올바른 이메일 주소를 입력해주세요.';
}
export function passwordError(value: string) {
  return Array.from(value).length >= 6 ? '' : '비밀번호를 6자 이상 입력해주세요.';
}
export function usernameError(value: string) {
  if (!value.trim()) return '아이디를 입력해주세요.';
  return /^[A-Za-z0-9_]{1,32}$/.test(value.trim()) ? '' : '아이디는 영문, 숫자, 밑줄(_)로 1~32자 입력해주세요.';
}
export function loginErrors(username: string, password: string) {
  return { username: usernameError(username), password: passwordError(password) };
}
export function signupErrors(nickname: string, username: string, password: string, confirm: string) {
  return { nickname: nickname.trim() ? '' : '닉네임을 입력해주세요.', username: usernameError(username), password: passwordError(password), confirm: confirm && password === confirm ? '' : '비밀번호가 일치하지 않아요.' };
}
export function hasErrors(errors: Record<string, string>) { return Object.values(errors).some(Boolean); }
