// Simgentic 0.5: passwords too common to allow. Only entries of 15 or more
// characters matter (shorter ones fail the length rule first). The check uses
// the whole password, lower-cased, as NIST SP 800-63B-4 describes. Add to it
// freely; a bigger breached-password list can replace it later.
const LIST = `passwordpassword password12345678 password123456789 password1234567890 passwordpassword1
123456789012345 1234567890123456 12345678901234567890 111111111111111 000000000000000 123123123123123
qwertyuiopasdfg qwertyuiopasdfgh qwertyuiopasdfghjkl qwertyuiop123456 qwertyuiop12345 1qaz2wsx3edc4rfv
1q2w3e4r5t6y7u8i 1q2w3e4r5t6y7u8i9o0p zaq12wsxcde34rfv asdfghjklqwertyu qazwsxedcrfvtgb qazwsxedcrfvtgbyhn
iloveyouiloveyou iloveyou1234567 iloveyouforever letmeinletmein1 letmein123456789 welcome12345678 welcome123456789
welcometothejungle correcthorsebatterystaple correct horse battery staple trustno1trustno1 changemechangeme
changeme12345678 administrator123 administrator1234 adminadminadmin1 rootrootrootroot passw0rdpassw0rd
p@ssw0rdp@ssw0rd p@ssword123456789 thisismypassword thisismypassword1 mypasswordismypassword
simgenticsimgentic simgentic123456 simgentic1234567 simgenticpassword claudeclaudeclaude anthropic123456789
abcdefghijklmnop abcdefghijklmnopqrstuvwxyz abc123abc123abc1 aaaaaaaaaaaaaaaa monkeymonkeymonkey dragondragondragon
football12345678 baseball12345678 superman12345678 batmanbatmanbatman starwarsstarwars sunshinesunshine
princessprincess shadowshadowshadow michaelmichaelmichael jordan23jordan23 qwerty123456789 qwerty1234567890
password!password! itsasecrettoeverybody nobodyknowsmypassword ihatepasswords iforgotmypassword1 ilovemyfamily123
ilovemydog123456 ilovemycat123456 happybirthday123 merrychristmas123 summer2026summer winter2026winter
letmeinplease123 opensesame123456 maryhadalittlelamb thequickbrownfox thequickbrownfoxjumpsoverthelazydog`;
export const COMMON_PASSWORDS = new Set(LIST.split(/\n/).flatMap(l => l.trim().split(/\s(?=\S)/)).map(s => s.toLowerCase()).filter(Boolean));
COMMON_PASSWORDS.add('correct horse battery staple');
