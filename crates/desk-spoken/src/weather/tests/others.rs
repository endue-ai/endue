//! How the weather is asked for in English, Japanese, Chinese, French and German.

use super::*;

#[test]
fn asked_for_in_english() {
    each(
        Lang::En,
        &[
            ("weather", "-", "-"),
            ("What's the weather?", "-", "-"),
            ("What’s the weather like today?", "today", "-"),
            ("How is the weather?", "-", "-"),
            (
                "what's the weather going to be like tomorrow",
                "tomorrow",
                "-",
            ),
            (
                "Tell me the weather for the day after tomorrow",
                "after-tomorrow",
                "-",
            ),
            ("Eris, what's the weather this weekend?", "weekend", "-"),
            (
                "can you tell me the weather forecast for this week, please?",
                "week",
                "-",
            ),
            (
                "what's the weather like in New York tomorrow",
                "tomorrow",
                "New York",
            ),
            ("New York weather", "-", "New York"),
            (
                "what's the temperature in Seoul right now?",
                "today",
                "Seoul",
            ),
            (
                "What will the weather be on Saturday in Paris?",
                "saturday",
                "Paris",
            ),
            ("weather in Shibuya, Tokyo", "-", "Shibuya"),
            ("what's the weather in San Francisco", "-", "San Francisco"),
            ("the weather in Washington DC", "-", "Washington DC"),
            ("what's today's weather", "today", "-"),
            ("tomorrow's forecast", "tomorrow", "-"),
            ("What's the weather near me?", "-", "here"),
            ("how cold is it outside?", "-", "-"),
            ("how hot will it be tomorrow", "tomorrow", "-"),
            ("How warm is it in Seoul?", "-", "Seoul"),
        ],
    );
    none(
        Lang::En,
        &[
            "weather app",
            "open the weather",
            "will it rain tomorrow?",
            "do I need an umbrella?",
            "weather in Paris, Texas",
            "weather in Paris and London",
            "weather today and tomorrow",
            "yesterday's weather",
            "next week's weather",
            "nice weather today",
            "tell me the weather every morning",
            "weather tonight",
            "how do you like the weather",
            "what is it like to be in Paris",
            "is it cold out",
            "how hot is it",
        ],
    );
}

#[test]
fn asked_for_in_japanese_and_chinese() {
    each(
        Lang::Ja,
        &[
            ("今日の天気は？", "today", "-"),
            ("今日の天気を教えて", "today", "-"),
            ("天気教えて", "-", "-"),
            ("明日の東京の天気は？", "tomorrow", "東京"),
            ("東京の明日の天気はどうですか", "tomorrow", "東京"),
            ("週末の天気はどう？", "weekend", "-"),
            ("土曜日の大阪の天気を教えてください", "saturday", "大阪"),
            ("今週の天気予報", "week", "-"),
            ("ここの天気は？", "-", "here"),
            ("外の気温は？", "-", "-"),
            ("東京は今何度？", "today", "東京"),
        ],
    );
    none(
        Lang::Ja,
        &[
            "昨日の天気は？",
            "来週の天気は？",
            "傘いる？",
            "毎日天気を教えて",
            "天気いいね",
            "東京と大阪の天気",
            "天気アプリを開いて",
        ],
    );
    each(
        Lang::Zh,
        &[
            ("今天天气怎么样？", "today", "-"),
            ("今天的天气", "today", "-"),
            ("北京明天天气怎么样", "tomorrow", "北京"),
            ("明天北京的天气怎么样？", "tomorrow", "北京"),
            ("告诉我上海的天气", "-", "上海"),
            ("后天天气如何", "after-tomorrow", "-"),
            ("这周末的天气怎么样", "weekend", "-"),
            ("周六天气怎么样", "saturday", "-"),
            ("这周天气", "week", "-"),
            ("今天气温多少？", "today", "-"),
            ("北京现在多少度", "today", "北京"),
        ],
    );
    none(
        Lang::Zh,
        &[
            "昨天天气怎么样",
            "下周天气怎么样",
            "要带伞吗",
            "每天告诉我天气",
            "天气真好",
            "北京和上海的天气",
        ],
    );
}

#[test]
fn asked_for_in_french_and_german() {
    each(
        Lang::Fr,
        &[
            ("Quel temps fait-il ?", "-", "-"),
            ("quel temps fait-il à Paris demain", "tomorrow", "Paris"),
            ("Quelle est la météo aujourd'hui ?", "today", "-"),
            ("donne-moi la météo de Lyon", "-", "Lyon"),
            ("Quel temps fera-t-il samedi ?", "saturday", "-"),
            ("la météo du week-end", "weekend", "-"),
            ("météo de la semaine", "week", "-"),
            (
                "quel temps fera-t-il après-demain à Nice",
                "after-tomorrow",
                "Nice",
            ),
            ("peux-tu me donner la météo ?", "-", "-"),
            ("il fait combien à Lyon ?", "-", "Lyon"),
        ],
    );
    none(
        Lang::Fr,
        &[
            "est-ce qu'il va pleuvoir demain ?",
            "la météo d'hier",
            "quel temps il fait la semaine prochaine",
            "combien de temps faut-il pour aller à Paris",
            "la météo de Paris et de Lyon",
        ],
    );
    each(
        Lang::De,
        &[
            ("Wie ist das Wetter?", "-", "-"),
            (
                "wie wird das Wetter am Samstag in Berlin",
                "saturday",
                "Berlin",
            ),
            ("Wie wird das Wetter morgen?", "tomorrow", "-"),
            ("Wetter übermorgen in München", "after-tomorrow", "München"),
            ("Sag mir das Wetter für heute", "today", "-"),
            ("Wettervorhersage für diese Woche", "week", "-"),
            ("Wie wird das Wetter am Wochenende?", "weekend", "-"),
            ("Wie kalt ist es draußen?", "-", "-"),
            ("wie warm wird es morgen", "tomorrow", "-"),
        ],
    );
    none(
        Lang::De,
        &[
            "Wie war das Wetter gestern?",
            "Brauche ich morgen einen Regenschirm?",
            "schönes Wetter heute",
            "Wetter in Berlin und Hamburg",
            "Wetter morgen früh",
        ],
    );
}
