// Section: a titled group of dashboard content. The description is literal text or a binding to the query caption.
import { createComponentImplementation } from '@a2ui/react/v0_9';
import { SectionApi } from '@sales/a2ui/layout-components';
import { renderChildren, type Build } from './render-children';

export const Section = createComponentImplementation(SectionApi, ({ props, buildChild, context }) => {
  const id = context.componentModel.id;
  const titleId = `${id}-title`;
  const description = typeof props.description === 'string' ? props.description : '';
  return (
    <section className="a2-section" data-section-id={id} aria-labelledby={titleId}>
      <header className="a2-section__head">
        <h2 className="a2-section__title" id={titleId}>{props.title}</h2>
        {description ? <p className="a2-section__desc">{description}</p> : null}
      </header>
      <div className="a2-section__body">{renderChildren(props.children, buildChild as Build, { components: context.surfaceComponents, slot: 'block' })}</div>
    </section>
  );
});
