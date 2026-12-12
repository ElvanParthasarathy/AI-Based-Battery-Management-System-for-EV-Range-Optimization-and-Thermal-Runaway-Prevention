import React from 'react';
import './footer.css';

export interface FooterLink {
  href: string;
  label: string;
  alternateLabel?: string;
  uiKey?: string;
}

export interface FooterGroup {
  heading?: string;
  alternateHeading?: string;
  uiKey?: string;
  links: readonly FooterLink[];
}

export interface SiteFooterProps {
  brand: string;
  brandHref?: string;
  brandKey?: string;
  alternateBrand?: string;
  alternateLang?: string;
  description?: string;
  alternateDescription?: string;
  descriptionKey?: string;
  groups: readonly FooterGroup[];
  copyright: string;
  navigationLabel?: string;
}

export default function SiteFooter({
  brand, brandHref = '/', brandKey, alternateBrand, alternateLang, description,
  alternateDescription, descriptionKey,
  groups, copyright, navigationLabel = 'Footer navigation',
}: SiteFooterProps) {
  return (
    <footer className="global-site-footer navil-site-footer">
      <div className="navil-footer-main">
        <div className="navil-footer-brand">
          <a href={brandHref}>
            <span data-ui-ta={brandKey}>{brand}</span>
            {alternateBrand && <span className="navil-footer-secondary" data-ui-en={brandKey} lang={alternateLang}>{alternateBrand}</span>}
          </a>
          {description && (
            <p className="navil-footer-description">
              <span data-ui-ta={descriptionKey}>{description}</span>
              {alternateDescription && <span className="navil-footer-secondary" data-ui-en={descriptionKey} lang={alternateLang}>{alternateDescription}</span>}
            </p>
          )}
        </div>
        <nav className="navil-footer-nav" aria-label={navigationLabel}>
          {groups.map(group => (
            <div className="navil-footer-group" key={group.heading ?? group.links[0]?.href}>
              {group.heading && (
                <p className="navil-footer-heading">
                  <span data-ui-ta={group.uiKey}>{group.heading}</span>
                  {group.alternateHeading && <span className="navil-footer-secondary" data-ui-en={group.uiKey} lang={alternateLang}>{group.alternateHeading}</span>}
                </p>
              )}
              <ul>
                {group.links.map(link => (
                  <li key={link.href}>
                    <a href={link.href}>
                      <span data-ui-ta={link.uiKey}>{link.label}</span>
                      {link.alternateLabel && <span className="navil-footer-secondary" data-ui-en={link.uiKey} lang={alternateLang}>{link.alternateLabel}</span>}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      <p className="navil-footer-copyright">{copyright}</p>
    </footer>
  );
}
