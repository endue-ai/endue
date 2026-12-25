//! A model that says what a test tells it to, and keeps what it was asked.
#![allow(dead_code)]

use std::cell::RefCell;
use std::collections::VecDeque;

use desk_tidy::{Asks, NoAnswer, Question};
use serde_json::{Value, json};

pub struct Says {
    answers: RefCell<VecDeque<Value>>,
    fails: Option<NoAnswer>,
    asked: RefCell<Vec<Question>>,
}

impl Says {
    pub fn new(answers: impl IntoIterator<Item = Value>) -> Self {
        Self {
            answers: RefCell::new(answers.into_iter().collect()),
            fails: None,
            asked: RefCell::default(),
        }
    }

    pub fn failing(why: NoAnswer) -> Self {
        Self {
            fails: Some(why),
            ..Self::new([])
        }
    }

    pub fn asked(&self) -> Vec<Question> {
        self.asked.borrow().clone()
    }
}

impl Asks for Says {
    fn ask(&self, question: &Question) -> Result<Value, NoAnswer> {
        self.asked.borrow_mut().push(question.clone());
        if let Some(why) = &self.fails {
            return Err(why.clone());
        }
        let answer = self.answers.borrow_mut().pop_front();
        Ok(answer.expect("an answer for every question"))
    }
}

pub fn fact(copy: &str, fact: &str, lasts: &str) -> Value {
    json!({ "copy": copy, "fact": fact, "lasts": lasts })
}

pub fn facts(facts: impl IntoIterator<Item = Value>) -> Value {
    json!({ "about": "", "facts": facts.into_iter().collect::<Vec<_>>() })
}

/// What it says at the second look: whether the line says so, and whether it goes on.
pub fn holds(said: &str, still: &str) -> Value {
    json!({ "because": "", "said": said, "still": still })
}
