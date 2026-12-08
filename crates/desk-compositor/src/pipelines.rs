//! The five render pipelines that draw items (shapes, surfaces filtered and surfaces texel for
//! texel, backdrops, each of these three reading its texture once, and glyphs) and their bind group
//! layouts: group 0 holds the item's uniform block (one buffer, dynamic offsets), group 1 a
//! surface's texture and sampler, or the glyph atlas's two pages and sampler; glyphs come in as
//! instances. One more halves a texture (ADR 0424), its group 0 that of a surface's texture, and
//! one draws a pass of a blur (ADR 0426), its groups those of a surface.

use crate::draw_list::ItemUniform;
use crate::text::GLYPH_SIZE;

/// The format of the smaller copies (ADR 0424).
pub(crate) const COPIES: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;

pub(crate) struct Pipelines {
    pub shape: wgpu::RenderPipeline,
    pub surface: wgpu::RenderPipeline,
    /// A surface read texel for texel (ADR 0209).
    pub surface_exact: wgpu::RenderPipeline,
    pub glyph: wgpu::RenderPipeline,
    /// What shows a blur in a rectangle (ADR 0426).
    pub backdrop: wgpu::RenderPipeline,
    /// What draws a texture into one of half its size, of [`COPIES`] (ADR 0424).
    pub halve: wgpu::RenderPipeline,
    /// What draws a pass of a blur into a target of the frame's format (ADR 0426).
    pub blur: wgpu::RenderPipeline,
    pub items: wgpu::BindGroupLayout,
    pub texture: wgpu::BindGroupLayout,
    pub atlas: wgpu::BindGroupLayout,
    pub sampler: wgpu::Sampler,
}

impl Pipelines {
    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Pipelines {
        let over = (format, Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING));
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("desk-compositor"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders.wgsl").into()),
        });
        let items = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("desk-compositor items"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: true,
                    min_binding_size: wgpu::BufferSize::new(ITEM_SIZE as u64),
                },
                count: None,
            }],
        });
        let texture = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("desk-compositor texture"),
            entries: &[texture_entry(0), sampler_entry(1)],
        });
        let atlas = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("desk-compositor atlas"),
            entries: &[texture_entry(0), texture_entry(1), sampler_entry(2)],
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("desk-compositor surfaces"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let shape = pipeline(
            device,
            &shader,
            &[&items],
            ("vs_item", "fs_shape"),
            &[],
            over,
        );
        let textured = ["fs_surface", "fs_surface_exact", "fs_backdrop"];
        let [surface, surface_exact, backdrop] = textured.map(|fragment| {
            let layouts = [&items, &texture];
            pipeline(device, &shader, &layouts, ("vs_item", fragment), &[], over)
        });
        let glyphs = [Some(wgpu::VertexBufferLayout {
            array_stride: GLYPH_SIZE,
            step_mode: wgpu::VertexStepMode::Instance,
            attributes: &wgpu::vertex_attr_array![
                0 => Float32x4, 1 => Float32x4, 2 => Float32x4, 3 => Uint32x4
            ],
        })];
        let glyph = pipeline(
            device,
            &shader,
            &[&items, &atlas],
            ("vs_glyph", "fs_glyph"),
            &glyphs,
            over,
        );
        let halving = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("desk-compositor halve"),
            source: wgpu::ShaderSource::Wgsl(include_str!("halve.wgsl").into()),
        });
        let halve = pipeline(
            device,
            &halving,
            &[&texture],
            ("vs_whole", "fs_halve"),
            &[],
            (COPIES, None),
        );
        let blurring = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("desk-compositor blur"),
            source: wgpu::ShaderSource::Wgsl(include_str!("blur.wgsl").into()),
        });
        let blur = pipeline(
            device,
            &blurring,
            &[&items, &texture],
            ("vs_whole", "fs_blur"),
            &[],
            (format, None),
        );
        Pipelines {
            shape,
            surface,
            surface_exact,
            glyph,
            backdrop,
            halve,
            blur,
            items,
            texture,
            atlas,
            sampler,
        }
    }

    /// The bind group a registered texture is drawn with.
    pub fn texture_group(
        &self,
        device: &wgpu::Device,
        view: &wgpu::TextureView,
        sampler: &wgpu::Sampler,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("desk-compositor texture"),
            layout: &self.texture,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(sampler),
                },
            ],
        })
    }

    /// The bind group the glyph atlas is drawn with: its mask page and its colour page.
    pub fn atlas_group(
        &self,
        device: &wgpu::Device,
        mask: &wgpu::TextureView,
        color: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("desk-compositor atlas"),
            layout: &self.atlas,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(mask),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(color),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
            ],
        })
    }

    /// The bind group over the item buffer (bound at a dynamic offset per item).
    pub fn items_group(&self, device: &wgpu::Device, buffer: &wgpu::Buffer) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("desk-compositor items"),
            layout: &self.items,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::Buffer(wgpu::BufferBinding {
                    buffer,
                    offset: 0,
                    size: wgpu::BufferSize::new(ITEM_SIZE as u64),
                }),
            }],
        })
    }
}

/// Bytes in one item's uniform block.
pub(crate) const ITEM_SIZE: usize = std::mem::size_of::<ItemUniform>();

fn texture_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Texture {
            multisampled: false,
            view_dimension: wgpu::TextureViewDimension::D2,
            sample_type: wgpu::TextureSampleType::Float { filterable: true },
        },
        count: None,
    }
}

fn sampler_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
        count: None,
    }
}

fn pipeline(
    device: &wgpu::Device,
    shader: &wgpu::ShaderModule,
    layouts: &[&wgpu::BindGroupLayout],
    (vertex, fragment): (&str, &str),
    buffers: &[Option<wgpu::VertexBufferLayout<'_>>],
    (format, blend): (wgpu::TextureFormat, Option<wgpu::BlendState>),
) -> wgpu::RenderPipeline {
    let layouts: Vec<Option<&wgpu::BindGroupLayout>> = layouts.iter().copied().map(Some).collect();
    let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some(fragment),
        bind_group_layouts: &layouts,
        immediate_size: 0,
    });
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some(fragment),
        layout: Some(&layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some(vertex),
            buffers,
            compilation_options: Default::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: shader,
            entry_point: Some(fragment),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend,
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: Default::default(),
        }),
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        multiview_mask: None,
        cache: None,
    })
}

#[cfg(test)]
#[path = "pipelines_tests.rs"]
mod tests;
