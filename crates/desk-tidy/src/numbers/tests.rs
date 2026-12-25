use super::*;

/// Each fact that is so of its line, by its numbers.
fn all_stand(those: &[(&str, &str)]) {
    let not: Vec<_> = those.iter().filter(|(l, f)| !stand(l, f)).collect();
    assert!(not.is_empty(), "dropped: {not:#?}");
}

/// Each fact with a number that its line does not have.
fn none_stands(those: &[(&str, &str)]) {
    let not: Vec<_> = those.iter().filter(|(l, f)| stand(l, f)).collect();
    assert!(not.is_empty(), "let through: {not:#?}");
}

#[test]
fn a_number_said_in_words_is_the_one_in_digits() {
    all_stand(&[
        (
            "나는 밤에 일하는 편이라 아침 아홉 시 전에는 알림 울리지 마",
            "아침 9시 이전에는 알림을 원하지 않음",
        ),
        ("여기서 일한 지 십 년째야", "10년째 같은 곳에서 일함"),
        ("나 애가 세 명이야", "아이가 3명 있음"),
        ("우리 할머니는 여든두 살이셔", "할머니가 82살임"),
        (
            "스무 살 때부터 담배 안 펴",
            "20살 때부터 담배를 피우지 않음",
        ),
        ("이십삼 층에 살아", "23층에 삼"),
        ("월급날은 이십오일이야", "월급날이 25일임"),
        ("毎朝六時に起きる", "毎朝6時に起きる"),
        ("家には猫が十二匹いる", "猫を12匹飼っている"),
        ("我有两个孩子", "有2个孩子"),
        ("我每天早上五点起床", "每天5点起床"),
        (
            "I've got twenty-one hens and three dogs",
            "Has 21 hens and 3 dogs",
        ),
        ("I get up at six every day", "Gets up at 6:00 every day"),
        ("J'ai quatre-vingt-dix-sept ans", "A 97 ans"),
        (
            "J'ai soixante et onze ans et deux chats",
            "A 71 ans et 2 chats",
        ),
        (
            "Ich habe einundzwanzig Hühner und zwei Hunde",
            "Hat 21 Hühner und 2 Hunde",
        ),
        ("Ich bin fünfundvierzig und nicht müde", "Ist 45 Jahre alt"),
        ("It takes 30 minutes, always", "Needs 30 minutes"),
    ]);
}

#[test]
fn a_number_by_itself_counts_whatever_is_counted() {
    all_stand(&[
        ("나 애가 둘이야", "아이가 2명임"),
        ("둘 다 우리 애야", "아이가 2명임"),
        ("우리 집은 넷이서 살아", "4명이 함께 삼"),
        ("나 올해 서른이야", "30살임"),
        ("나 올해 쉰이야", "50살임"),
        ("우리 막내는 스물둘이야", "막내가 22살임"),
    ]);
}

#[test]
fn the_letters_of_a_number_in_another_word_are_none() {
    none_stands(&[
        ("집에 인터넷 설치했어", "인터넷을 4년째 씀"),
        ("나 이사했어", "2번 이사함"),
        ("이번 달부터 일 그만뒀어", "2년째 쉼"),
        ("오늘부터 한국어 공부해", "1시간씩 5일 공부함"),
        ("나는 넷플릭스만 봐", "하루 4시간 봄"),
        ("나는 셋째야", "아이가 3명임"),
        ("나 하나은행에 다녀", "은행에 1년째 다님"),
        ("나는 시장 둘러보는 걸 좋아해", "시장 2곳을 좋아함"),
        ("나는 월요일마다 쉰다", "월요일마다 50분 쉼"),
        ("내가 공부한 시간이 아까워", "1시간 공부함"),
        ("나 하나도 안 피곤해", "1명임"),
        ("一緒に住んでいる", "1人で住んでいる"),
        ("I play tennis with someone", "Plays with 10 people"),
        ("I live in Portland", "Lives in Portland since 2024"),
    ]);
}

#[test]
fn a_larger_number_is_read_whole() {
    all_stand(&[
        ("월세가 오십만 원이야", "월세가 50만 원임"),
        ("월세가 50만 원이야", "월세가 500,000원임"),
        ("내 연봉은 팔천이백만 원이야", "연봉이 8천2백만 원임"),
        ("내 연봉은 팔천이백만 원이야", "연봉이 8,200만 원임"),
        ("내 연봉은 8천 2백만 원이야", "연봉이 8200만 원임"),
        ("집이 일억 이천만 원이야", "집값이 1억 2천만 원임"),
        ("우리 회사 직원이 백오 명이야", "직원이 105명임"),
        ("행사에 백이십 명이 와", "행사에 120명이 옴"),
        ("우리 할머니는 백두 살이셔", "할머니가 102살임"),
        ("우리 집은 천구백사십 년에 지었어", "집을 1940년에 지음"),
        ("이공일팔 년부터 여기서 일해", "2018년부터 일함"),
        ("家賃は十二万円だよ", "家賃は12万円"),
        ("社員は百二十人いる", "社員は120人いる"),
        ("一九九五年に生まれた", "1995年に生まれた"),
        ("我们公司有一百二十个人", "公司有120个人"),
        ("房租三千五百块", "房租3500块"),
        ("There are two hundred and six members", "Has 206 members"),
        ("I pay nine hundred a month", "Pays 900 a month"),
        ("My rent is twelve hundred dollars", "Rent is $1,200"),
        ("I keep a dozen hens", "Keeps 12 hens"),
        ("I was born in nineteen eighty-four", "Was born in 1984"),
        ("J'ai cent vingt poules", "A 120 poules"),
        (
            "Je suis née en mille neuf cent quatre-vingt-quinze",
            "Est née en 1995",
        ),
        ("Wir haben zwei Millionen Kunden", "Hat 2 Millionen Kunden"),
        (
            "Wir sind zweihundertsechs Mitglieder",
            "Der Verein hat 206 Mitglieder",
        ),
    ]);
    none_stands(&[
        ("우리 회사 직원이 백오 명이야", "직원이 5명임"),
        ("행사에 백이십 명이 와", "행사에 20명이 옴"),
        ("우리 할머니는 백두 살이셔", "할머니가 2살임"),
        ("우리 집은 천구백사십 년에 지었어", "집을 40년에 지음"),
        ("월세가 오십만 원이야", "월세가 50원임"),
        ("월세가 50만 원이야", "월세가 50원임"),
        ("There are two hundred and six members", "Has 6 members"),
        ("There are two hundred and six members", "Has 2 members"),
        ("I pay nine hundred a month", "Pays 9 a month"),
        ("I keep two dozen hens", "Keeps 2 hens"),
        ("I was born in nineteen eighty-four", "Is 19 years old"),
        ("J'ai cent vingt poules", "A 20 poules"),
        ("Wir haben zwei Millionen Kunden", "Hat 2 Kunden"),
        ("我们公司有一百二十个人", "公司有20个人"),
        ("社員は百二十人いる", "社員は20人いる"),
        ("一九九五年に生まれた", "5年に生まれた"),
    ]);
}

#[test]
fn an_hour_is_read_with_its_minutes() {
    all_stand(&[
        ("매일 아침 여섯 시 반에 일어나", "매일 6시 30분에 일어남"),
        ("나는 6시 반에 일어나", "6시 30분에 일어남"),
        ("오후 세시 십오분에 퇴근해", "3시 15분에 퇴근함"),
        ("I get up at half past six", "Gets up at 6:30"),
        ("I get up at six thirty", "Gets up at 6:30"),
        ("I leave at quarter to eight", "Leaves at 7:45"),
        ("I leave at ten past eight", "Leaves at 8:10"),
        ("Yoga starts at half seven", "Yoga starts at 7:30"),
        ("I work from ten to six", "Works from 10 to 6"),
        ("I work nine to five", "Works 9 to 5"),
        ("毎朝六時半に起きる", "毎朝6時30分に起きる"),
        ("我每天早上五点半起床", "每天5点30分起床"),
        ("Je me lève à six heures et demie", "Se lève à 6 h 30"),
        ("Je pars à huit heures moins le quart", "Part à 7h45"),
        ("Je pars à huit heures dix", "Part à 8 h 10"),
        ("Ich stehe um halb sieben auf", "Steht um 6:30 Uhr auf"),
        ("Ich stehe um halb 7 auf", "Steht um 6:30 Uhr auf"),
        ("Ich stehe um 6.30 Uhr auf", "Steht um 6:30 Uhr auf"),
        ("Ich gehe um Viertel nach sieben", "Geht um 7:15 Uhr"),
        ("Ich esse immer um halb eins", "Isst um 12:30 Uhr"),
        ("My son starts school at 8:15", "Son starts at 8:15"),
        ("회의는 09:00에 시작해", "회의가 9시에 시작함"),
        ("Ich stehe um halb sieben auf", "Steht um 6.30 Uhr auf"),
        ("I work from 10am to 6pm", "Works 10 to 6"),
        ("매일 6시 10명이 모여", "매일 6시에 10명이 모임"),
        ("我每天5点30起床", "每天5:30起床"),
        ("À six heures deux amis arrivent", "2 amis arrivent à 6 h"),
        ("I take two after eight", "Takes 2 after 8"),
    ]);
    none_stands(&[
        ("Ich stehe um halb sieben auf", "Steht um 7 Uhr auf"),
        ("Ich stehe um halb 7 auf", "Steht um 7 Uhr auf"),
        ("다시 반복해 줘 매일 여섯 시에", "매일 6시 30분에 반복함"),
        ("매일 여섯 시 반복해 줘", "매일 6시 30분에 반복함"),
        ("나는 여섯 시 반에 일어나", "6시에 일어남"),
        ("I get up at six", "Gets up at 6:30"),
        ("My son starts school at 8:15", "Starts school at 8:00"),
        ("I get up at half past six", "Gets up at 6:00"),
        ("I run at half past six", "Runs 30 km"),
        ("나는 하루에 세 시간 공부해", "3시에 공부함"),
    ]);
}

#[test]
fn another_number_is_not_in_the_line() {
    none_stands(&[
        (
            "아침 열아홉 시 전에는 울리지 마",
            "9시 전에는 알림을 원하지 않음",
        ),
        ("I've got twenty-one hens", "Has 20 hens"),
        ("I've got twenty-one hens", "Has 1 hen"),
        ("J'ai quatre-vingt-dix ans", "A 80 ans"),
        ("J'ai quatre-vingt-dix ans", "A 4 ans"),
        ("Ich habe einundzwanzig Hühner", "Hat 20 Hühner"),
        ("나는 세 시에 자", "13시에 잠"),
        ("Pay is 3.5 percent", "Pay is 3.7 percent"),
        ("Pay is 3.50 an hour", "Pay is 3.80 an hour"),
    ]);
}

#[test]
fn some_is_no_number() {
    none_stands(&[
        ("애들이 두세 명 와", "아이 3명이 옴"),
        ("손님이 대여섯 명 와", "손님이 6명 옴"),
        ("손님이 이삼십 명 와", "손님이 30명 옴"),
        ("我每周跑两三次", "每周跑3次"),
        ("客は二三十人来る", "客は30人来る"),
    ]);
}

#[test]
fn a_day_of_the_month_is_told_from_the_numeral_one() {
    all_stand(&[
        ("월급날은 이십일이야", "월급날이 20일임"),
        ("내 생일은 시월 삼일이야", "생일이 10월 3일임"),
        ("내 생일은 유월 이십일일이야", "생일이 6월 21일임"),
        ("나 백일 된 아기 있어", "100일 된 아기가 있음"),
        ("오일마다 화분에 물 줘", "5일마다 화분에 물을 줌"),
    ]);
    none_stands(&[
        ("내 생일은 유월 이십일일이야", "생일이 6월 20일임"),
        ("나는 삼사일에 한 번 씻어", "4일에 1번 씻음"),
        ("요즘 일이 많아", "2일 동안 일함"),
    ]);
}

#[test]
fn no_text_is_too_odd_to_read() {
    for text in [
        "",
        " ",
        "일일일일일일일일일일일일일일일일일일일일일일일일일일일일",
        "99999999999999999999999999999999만",
        "만만만만억억억억조",
        "억억 9억 9억",
        "0:0 0:00 00:60 1,2,3,4 1,,2 1..2 3:",
        "6시반반반 시 시반 시간 7시 분",
        "half half past half past past six hundred hundred and",
        "vier vor vor eins nach nach halb halb Uhr Uhr 25 Uhr",
        "moins le quart et demie 3 heures moins moins le quart",
        "一二三四五六七八九十百千万億二三",
        "🎂 3️⃣ ½ ① ٣ ３",
    ] {
        for tongue in [
            Tongue::Korean,
            Tongue::Japanese,
            Tongue::Chinese,
            Tongue::French,
            Tongue::German,
            Tongue::Latin,
        ] {
            for said in [true, false] {
                let _ = read(text, tongue, said);
            }
        }
        assert!(stand(text, text) || !text.is_empty(), "{text}");
    }
}

#[test]
fn digits_are_read_with_their_marks() {
    let of = |text: &str| Digits::of(text).map(|d| (d.of, d.part.map(|(_, p)| p), d.length));
    let part = |of: &str, part: &str, length| Some((of.to_owned(), Some(part.to_owned()), length));
    let whole = |of: &str, length| Some((of.to_owned(), None, length));
    assert_eq!(of("1,200,000 won"), whole("1200000", 9));
    assert_eq!(of("1.200 €"), whole("1200", 5));
    assert_eq!(of("2024,300"), part("2024", "300", 8));
    assert_eq!(of("3.5%"), part("3", "5", 3));
    assert_eq!(of("06:30"), part("6", "30", 5));
    assert_eq!(of("6：30"), part("6", "30", 6));
    assert_eq!(of("3:1"), whole("3", 1));
    assert_eq!(of("8:75"), whole("8", 1));
    assert_eq!(of("007."), whole("7", 3));
    assert_eq!(of("00"), whole("0", 2));
    assert_eq!(of("x1"), None);
}
