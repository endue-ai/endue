//! The model, ONNX on the CPU through tract: features in (`input_features`, 1 × 80 × 800), how
//! likely the turn is complete out (a sigmoid, 1 × 1). The file's own shape notes for the inner
//! tensors name the batch with a symbol tract will not match to 1, so they are dropped and tract
//! works the shapes out itself. Planned once.

use std::path::Path;

use tract_onnx::prelude::*;

use crate::mel::{FRAMES, MELS};

pub struct Model {
    plan: TypedRunnableModel<TypedModel>,
}

impl Model {
    pub fn open(path: &Path) -> Result<Self, String> {
        let plan = (|| -> TractResult<_> {
            let onnx = tract_onnx::onnx();
            let mut proto = onnx.proto_model_for_path(path)?;
            if let Some(graph) = proto.graph.as_mut() {
                graph.value_info.clear();
            }
            onnx.model_for_proto_model(&proto)?
                .with_input_fact(0, f32::fact([1, MELS, FRAMES]).into())?
                .into_optimized()?
                .into_runnable()
        })()
        .map_err(|e| format!("the line-end model does not load: {e}"))?;
        Ok(Self { plan })
    }

    /// How likely the turn whose `features` these are is complete, 0 to 1.
    pub fn ended(&self, features: &[f32]) -> Result<f32, String> {
        let run = || -> TractResult<f32> {
            let input = Tensor::from_shape(&[1, MELS, FRAMES], features)?;
            let out = self.plan.run(tvec!(input.into()))?;
            let view = out
                .first()
                .ok_or_else(|| TractError::msg("no output"))?
                .to_array_view::<f32>()?;
            view.iter()
                .next()
                .copied()
                .ok_or_else(|| TractError::msg("an empty output"))
        };
        run().map_err(|e| format!("the line-end model failed: {e}"))
    }
}
