//! The speaker model, ONNX on the CPU through tract: filterbank frames in (`x`, 1 × T × 80, T
//! free), the voice's embedding out (`embedding`, 1 × D). Planned once for any length.

use std::path::Path;

use tract_onnx::prelude::*;

use crate::fbank::BANDS;

pub struct Model {
    plan: TypedRunnableModel<TypedModel>,
}

impl Model {
    pub fn open(path: &Path) -> Result<Self, String> {
        let plan = (|| -> TractResult<_> {
            let mut model = tract_onnx::onnx().model_for_path(path)?;
            let frames = model.symbols.sym("T");
            model.set_input_fact(
                0,
                f32::fact([1.to_dim(), frames.to_dim(), BANDS.to_dim()]).into(),
            )?;
            model.into_optimized()?.into_runnable()
        })()
        .map_err(|e| format!("the speaker model does not load: {e}"))?;
        Ok(Self { plan })
    }

    /// The embedding of `frames`, as the model gives it (not yet of unit length).
    pub fn embed(&self, frames: &[[f32; BANDS]]) -> Result<Vec<f32>, String> {
        let flat: Vec<f32> = frames.iter().flatten().copied().collect();
        let run = || -> TractResult<Vec<f32>> {
            let input = Tensor::from_shape(&[1, frames.len(), BANDS], &flat)?;
            let out = self.plan.run(tvec!(input.into()))?;
            let view = out
                .first()
                .ok_or_else(|| TractError::msg("no output"))?
                .to_array_view::<f32>()?;
            Ok(view.iter().copied().collect())
        };
        run().map_err(|e| format!("the speaker model failed: {e}"))
    }
}
